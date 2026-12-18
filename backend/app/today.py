"""Today: what changed on the board's companies, one ranked row per company.

The Overview already lists board deals, filings, movers and chart signals, but as separate lists by source,
so a company with a filing, a deal and a price move on the same day shows up in three places and none of
them says "look here first". This folds those feeds together by company and ranks the result:

    move      the stock moved 4%+ on a scanned session (data/movers/<date>.json), with the reason found
    filing    a filing that can move a price: weight 3+ in data/announcements/latest.json
    deal      bulk/block deals, after dropping same-day round trips (data/deals/latest.json)
    insider   promoters, directors and other insiders buying or selling in the market
              (data/insider_trades/latest.json) -- gifts, pledges and transfers are left out
    results   results due within the next week (data/results_calendar_in/latest.json)
    signal    a chart breakout or setup on the latest session (chart_data/setups.json)

A company ranks higher when more than one kind of thing happened to it, when the event is heavier (a large
deal, a results filing, a promoter buying) and when it is from the latest day in the window. The weights
below are judgement, not a model: they only order the list, and every event stays visible on its row.

Nothing is fetched here; the answer is rebuilt only when one of the files changes.
"""
from __future__ import annotations

import json
import math
import re
import threading
from datetime import date, timedelta
from pathlib import Path

from .movers.companies import board_map

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA = BACKEND_DIR / "data"
FILES = {
    "deals": DATA / "deals" / "latest.json",
    "ann": DATA / "announcements" / "latest.json",
    "insider": DATA / "insider_trades" / "latest.json",
    "rescal": DATA / "results_calendar_in" / "latest.json",
    "setups": BACKEND_DIR / "chart_data" / "setups.json",
    "companies": DATA / "companies_raw.json",
}
MOVERS_DIR = DATA / "movers"

MATERIAL_WEIGHT = 3            # same line the Announcements page draws
RESULTS_AHEAD_DAYS = 7
MARKET_MODES = ("market purchase", "market sale")
MAX_EVENTS_PER_KIND = 3        # shown per company; the count of the rest is kept in `more`
MOVER_FILES = 15               # sessions read back; the window is at most 14 days
SUSPECT_MOVE = 20.5            # a bigger move with no reason and no corporate action is usually a data artefact
SIGNAL_LABEL = {"high52": "New 52-week high", "low52": "New 52-week low", "breakout": "Breakout",
                "ath": "All-time high", "forming": "Base forming", "verge": "Close to a breakout"}
# "Acme Limited has informed the Exchange regarding ..." -> "..."
_BOILERPLATE = re.compile(r"^.{0,90}?\b(?:has|have)\s+(?:informed|submitted to)\s+the\s+exchanges?\s+"
                          r"(?:about|regarding|that|of|a copy of|with)?\s*", re.I)


def _plain(summary: str) -> str:
    text = _BOILERPLATE.sub("", str(summary or "").strip(), count=1).strip(" '\"")
    return (text[:1].upper() + text[1:])[:220]

_lock = threading.Lock()
_cache: dict = {}


def _load(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _stamp() -> tuple:
    def mt(p: Path) -> float:
        try:
            return p.stat().st_mtime
        except OSError:
            return 0.0
    movers = sorted(MOVERS_DIR.glob("????-??-??.json"))[-8:] if MOVERS_DIR.is_dir() else []
    return tuple(mt(p) for p in FILES.values()) + tuple((p.name, mt(p)) for p in movers)


def _num(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def round_trip_keys(deals: list[dict]) -> set[tuple]:
    """(date, symbol, client) of same-day round trips: both sides, net under a quarter of what was traded.
    The same rule as the Deals page (app.js dlPrepare) and the history archive (mark_round_trips)."""
    net: dict[tuple, dict] = {}
    for d in deals:
        if d.get("side") in ("BUY", "SELL"):
            g = net.setdefault((d.get("date"), d.get("symbol"), d.get("client") or ""), {"BUY": 0.0, "SELL": 0.0})
            g[d["side"]] += _num(d.get("quantity"))
    return {k for k, g in net.items() if g["BUY"] > 0 and g["SELL"] > 0 and abs(g["BUY"] - g["SELL"]) < 0.25 * (g["BUY"] + g["SELL"])}


def _cr(v: float) -> str:
    return f"₹{v:,.0f} cr" if v >= 100 else f"₹{v:,.1f} cr" if v >= 1 else f"₹{v * 100:,.0f} lakh"


def build(days: int = 3) -> dict:
    """Every board company with something to report in the `days` calendar days up to the newest dated row."""
    bmap = board_map()                                             # NSE symbol -> board code
    names = {str(r.get("code")): r.get("name") for r in (_load(FILES["companies"]) or []) if r.get("code")}

    deals = (_load(FILES["deals"]) or {}).get("deals") or []
    anns = (_load(FILES["ann"]) or {}).get("announcements") or []
    trades = (_load(FILES["insider"]) or {}).get("trades") or []
    rescal = (_load(FILES["rescal"]) or {}).get("items") or []
    setups = _load(FILES["setups"]) or {}
    mover_files = sorted(MOVERS_DIR.glob("????-??-??.json")) if MOVERS_DIR.is_dir() else []

    mover_files = mover_files[-MOVER_FILES:]

    def code_of(row: dict) -> str | None:
        return row.get("board_code") or bmap.get(str(row.get("symbol") or "").upper())

    # Everything is gathered first and windowed afterwards, so the window ends on the newest day that has
    # something on a board company (not on a day when only non-board filings arrived).
    found: list[tuple[str, dict]] = []
    in_window = lambda d: bool(d)                                  # noqa: E731

    def add(code, kind, day, title, detail="", tone="", weight=1.0, url="", name=""):
        if not code or not day:
            return
        code = str(code)
        if name and code not in names:
            names[code] = name
        found.append((code, {"type": kind, "date": day, "title": title, "detail": detail, "tone": tone,
                             "url": url or "", "weight": weight}))

    # --- price moves, with the reason the scan found
    for path in mover_files:
        if not in_window(path.stem):
            continue
        for m in (_load(path) or {}).get("moves") or []:
            code = code_of(m)
            pct = _num(m.get("pct_change"))
            if not code or not pct:
                continue
            why = m.get("why") or {}
            reason = why.get("headline") if why.get("confidence") not in (None, "none") else ""
            ca = m.get("corporate_action")
            if abs(pct) > SUSPECT_MOVE and not reason and not ca:
                continue
            add(code, "move", path.stem, f"{'+' if pct > 0 else ''}{pct:.1f}%",
                reason or (f"corporate action: {ca}" if isinstance(ca, str) and ca else "no reason found"),
                "up" if pct > 0 else "down", min(abs(pct), 20) / 4 + (2 if reason else 0), name=m.get("name") or "")

    # --- filings that can move a price
    filed = set()
    for a in anns:
        if in_window(a.get("date")) and _num(a.get("weight")) >= MATERIAL_WEIGHT:
            kind, detail = str(a.get("kind") or a.get("category") or "filing"), _plain(a.get("summary"))
            key = (code_of(a), a["date"], kind, detail[:80])       # the same filing is often lodged twice
            if key not in filed:
                filed.add(key)
                add(code_of(a), "filing", a["date"], kind[:1].upper() + kind[1:], detail, "", _num(a.get("weight")),
                    a.get("url"), a.get("name") or "")

    # --- bulk and block deals, net of round trips, one line per client and side
    churn = round_trip_keys(deals)
    seen = set()
    agg: dict[tuple, dict] = {}
    for d in deals:
        code = code_of(d)
        key = (d.get("date"), d.get("symbol"), d.get("client") or "")
        dup = key + (d.get("side"), d.get("quantity"), d.get("price"))   # a block deal is listed again as bulk
        if not code or not in_window(d.get("date")) or key in churn or dup in seen or d.get("side") not in ("BUY", "SELL"):
            continue
        seen.add(dup)
        g = agg.setdefault((code, d["date"], d.get("client") or "", d["side"]), {"cr": 0.0, "name": d.get("name") or ""})
        g["cr"] += _num(d.get("value_cr"))
    for (code, day, client, side), g in agg.items():
        add(code, "deal", day, f"{'Bought' if side == 'BUY' else 'Sold'} {_cr(g['cr'])}", client,
            "up" if side == "BUY" else "down", 2 + math.log10(max(g["cr"], 1)), name=g["name"])

    # --- insiders dealing in the market
    for t in trades:
        mode = str(t.get("mode") or "").strip().lower()
        if not in_window(t.get("date")) or t.get("side") not in ("BUY", "SELL") or mode not in MARKET_MODES:
            continue
        promoter = "promoter" in str(t.get("category") or "").lower()
        buy = t["side"] == "BUY"
        add(code_of(t), "insider", t["date"],
            f"{'Promoter' if promoter else 'Insider'} {'bought' if buy else 'sold'} {_cr(_num(t.get('value_cr')))}",
            f"{t.get('person') or ''} · {t.get('category') or ''}".strip(" ·"),
            "up" if buy else "down", (4 if promoter else 2.5) if buy else 2, name=t.get("name") or "")

    # --- results coming up
    today = date.today().isoformat()
    horizon = (date.today() + timedelta(days=RESULTS_AHEAD_DAYS)).isoformat()
    for i in rescal:
        if i.get("code") and today <= str(i.get("date") or "") <= horizon and i.get("status") in ("confirmed", "expected"):
            near = (date.fromisoformat(i["date"]) - date.today()).days <= 2
            add(str(i["code"]), "results", i["date"], str(i.get("result") or "Results"),
                "confirmed board meeting" if i["status"] == "confirmed" else "expected (last year's date)",
                "", (3 if near else 1.5) + (0.5 if i["status"] == "confirmed" else 0), i.get("url"), i.get("name") or "")

    # --- chart signals on the latest session (the feed lists one stock under several screens: keep the first)
    if in_window(setups.get("as_of")):
        signalled = set()
        for f in setups.get("feed") or []:
            code = str(f.get("code") or "")
            if code in names and code not in signalled:
                signalled.add(code)
                chg = _num(f.get("chg_pct"))
                kind = str(f.get("kind") or "")
                text = str(f.get("text") or "")
                add(code, "signal", setups["as_of"], SIGNAL_LABEL.get(kind, kind or "Chart signal"),
                    (text[:1].upper() + text[1:])[:200], "down" if kind == "low52" else "up" if chg >= 0 else "down", 1.5)

    past = [e["date"] for _, e in found if e["type"] != "results"]
    if not past:
        return {"as_of": None, "from": None, "days": days, "count": 0, "companies": []}
    as_of = max(past)
    start = (date.fromisoformat(as_of) - timedelta(days=max(1, days) - 1)).isoformat()
    events: dict[str, list[dict]] = {}
    for code, e in found:
        if e["type"] == "results" or start <= e["date"] <= as_of:
            e["weight"] = round(e["weight"] * (1.0 if e["date"] >= as_of or e["type"] == "results" else 0.7), 2)
            events.setdefault(code, []).append(e)

    order = {"results": 0, "filing": 1, "insider": 2, "deal": 3, "move": 4, "signal": 5}
    companies = []
    for code, evs in events.items():
        if code not in names:
            continue
        kinds = {e["type"] for e in evs}
        best: dict[str, float] = {}
        for e in evs:
            best[e["type"]] = max(best.get(e["type"], 0.0), e["weight"])
        extra = sum(0.5 for e in evs) - 0.5 * len(kinds)            # more of the same kind counts a little
        rank = sum(best.values()) + 1.5 * (len(kinds) - 1) + min(extra, 2.0)
        evs.sort(key=lambda e: (order[e["type"]], -e["weight"], e["date"]))
        shown, more, per = [], 0, {}
        for e in evs:
            per[e["type"]] = per.get(e["type"], 0) + 1
            if per[e["type"]] <= MAX_EVENTS_PER_KIND:
                shown.append(e)
            else:
                more += 1
        companies.append({"code": code, "name": names[code], "rank": round(rank, 2), "kinds": sorted(kinds, key=order.get),
                          "events": shown, "more": more})
    companies.sort(key=lambda c: (-c["rank"], c["name"] or ""))
    return {"as_of": as_of, "from": start, "days": days, "count": len(companies), "companies": companies}


def today(days: int = 3) -> dict:
    days = max(1, min(int(days), 14))
    stamp = (_stamp(), date.today().isoformat())      # results-due lines depend on the day as well as the files
    with _lock:
        hit = _cache.get(days)
        if hit and hit[0] == stamp:
            return hit[1]
    out = build(days)
    with _lock:
        _cache[days] = (stamp, out)
    return out
