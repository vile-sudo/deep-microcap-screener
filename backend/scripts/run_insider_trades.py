"""
Insider trading & SAST disclosures -- promoters/directors/KMPs' own buy/sell/pledge transactions,
NSE's own reports (app/movers/insider_trading.py). Same dashboard section as Bulk & Block Deals
(scripts/run_deals.py): both are "who's doing what, disclosed" signals, just from different SEBI
regulations -- bulk/block names any large counterparty, this names the company's own insiders.

    cd backend
    python scripts/run_insider_trades.py               # last 14 days of NSE's summary feed
    python scripts/run_insider_trades.py --days 60      # a deeper one-off backfill

Runs inside .github/workflows/daily.yml (alongside deals/announcements/deal clusters). Cheap to run
often: NSE's summary list is one request regardless of window size, and every disclosure this script has
already seen (by its own unique appId) is skipped -- only genuinely new disclosures cost an extra
request, for their one XBRL XML file. A normal night sees roughly 5-15 new disclosures market-wide; the
default 14-day window is just a safety margin against a missed run, not the normal cost.

Writes backend/data/insider_trades/latest.json, which app/routers/deals.py serves to the dashboard's
Bulk & Block Deals page (its "Insider Trading" tab).
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.movers.companies import board_map, name_lookup  # noqa: E402
from app.movers.insider_trading import fetch_detail, list_recent, open_session  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parent.parent
OUT_FILE = BACKEND_DIR / "data" / "insider_trades" / "latest.json"
RETENTION_DAYS = 120
# NSE's full bhavcopy: per stock, the day's traded quantity and how much of it was taken into demat. It names
# nobody, but set against a disclosed market trade it shows how much of that day's real buying (or selling)
# the insider was.
DELIVERY_URL = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{d}.csv"
DELIVERY_SERIES = ("EQ", "BE", "BZ", "SM", "ST")
MARKET_MODES = ("Market Purchase", "Market Sale")
DELIVERY_GRACE_DAYS = 4      # a trade date with still no file after this is a holiday or a wrong date: not retried


def _broadcast_dt(raw: str):
    try:
        return datetime.strptime(raw, "%d-%b-%Y %H:%M:%S")
    except (TypeError, ValueError):
        return None


def trade_key(r: dict) -> str:
    """What the trade is, not which filing reported it: who, when, which way, how many shares, and the
    holding before and after. The holding matters -- two sales of 15,000 shares on one day that take a
    holding from 2,79,332 to 2,64,332 and then to 2,49,332 are two trades, not one filed twice."""
    def whole(v):
        try:
            return str(int(float(v or 0)))
        except (TypeError, ValueError):
            return str(v)
    return "|".join([str(r.get("date") or ""), str(r.get("symbol") or ""), " ".join(str(r.get("person") or "").split()),
                     str(r.get("transaction_type") or ""), whole(r.get("quantity")), whole(r.get("pre_qty")),
                     whole(r.get("post_qty"))]).lower()


def dedupe(rows: list[dict]) -> tuple[list[dict], dict[str, str]]:
    """Companies often file one disclosure twice (a corrected upload, or once per exchange format): NSE gives
    each filing its own appId, so both arrived as separate rows. Keeps the latest filing of each trade.
    Returns (rows, {dropped appId: its trade date})."""
    best: dict[str, dict] = {}
    dropped: dict[str, str] = {}
    for r in rows:
        k = trade_key(r)
        cur = best.get(k)
        if cur is None:
            best[k] = r
            continue
        newer = (_broadcast_dt(r.get("broadcast_at")) or datetime.min) > (_broadcast_dt(cur.get("broadcast_at")) or datetime.min)
        keep, drop = (r, cur) if newer else (cur, r)
        best[k] = keep
        dropped[str(drop["app_id"])] = drop["date"]
    return list(best.values()), dropped


def delivery_book(session, day: str) -> dict | None:
    """{symbol: [traded qty, delivered qty]} for one session (YYYY-MM-DD), or None when NSE has no file for it."""
    r = session.get(DELIVERY_URL.format(d=datetime.strptime(day, "%Y-%m-%d").strftime("%d%m%Y")),
                    headers={"Accept": "text/csv,*/*", "Referer": "https://www.nseindia.com/"}, timeout=40)
    if r.status_code != 200 or "DELIV_QTY" not in r.text[:400]:
        return None
    book: dict[str, list] = {}
    for row in csv.DictReader(io.StringIO(r.text), skipinitialspace=True):
        row = {k.strip(): (v or "").strip() for k, v in row.items() if k}
        if row.get("SERIES") not in DELIVERY_SERIES:
            continue
        try:
            traded = float(row.get("TTL_TRD_QNTY") or 0)
            # trade-for-trade series settle every trade by delivery, so NSE prints "-" there: all of it was delivered
            delivered = traded if row.get("DELIV_QTY") in ("-", "") and row["SERIES"] in ("BE", "BZ", "ST") else float(row.get("DELIV_QTY") or "")
        except ValueError:
            continue
        cur = book.setdefault(row["SYMBOL"], [0.0, 0.0])
        cur[0] += traded
        cur[1] += delivered
    return book


def add_delivery(rows: list[dict], no_file: list[str], today: str, fetch, budget: int = 40) -> int:
    """Put "dlv": [traded, delivered] on every market trade that does not have it yet (None when the stock did
    not trade on NSE that day), newest dates first, at most `budget` daily files a run. `no_file` collects the
    dates NSE has no file for, so they are not asked for again. Returns how many rows were filled."""
    want = sorted({r["date"] for r in rows if r.get("mode") in MARKET_MODES and "dlv" not in r and r["date"] not in no_file
                   and r["date"] <= today}, reverse=True)[:budget]
    filled = 0
    for day in want:
        try:
            book = fetch(day)
        except Exception as e:  # noqa: BLE001 - one bad day must not lose the run
            print(f"run_insider_trades: delivery file for {day} failed ({e})")
            continue
        if book is None:
            if (datetime.strptime(today, "%Y-%m-%d") - datetime.strptime(day, "%Y-%m-%d")).days > DELIVERY_GRACE_DAYS:
                no_file.append(day)
            continue
        for r in rows:
            if r["date"] == day and r.get("mode") in MARKET_MODES and "dlv" not in r:
                hit = book.get(r["symbol"])
                r["dlv"] = [int(hit[0]), int(hit[1])] if hit and hit[1] > 0 else None
                filled += 1
    return filled


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--delivery-budget", type=int, default=40, help="most daily delivery files to fetch in one run")
    ap.add_argument("--no-fetch", action="store_true", help="tidy the file already on disk without calling NSE")
    ap.add_argument("--days", type=int, default=14, help="how far back into NSE's summary feed to look for new disclosures")
    args = ap.parse_args()

    try:
        doc = json.loads(OUT_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        doc = {}
    existing = doc.get("trades") or []
    dup_ids: dict[str, str] = dict(doc.get("dup_ids") or {})   # repeat filings already dropped: never fetched again
    known_ids = {str(r["app_id"]) for r in existing if r.get("app_id")} | set(dup_ids)

    try:
        session = None if args.no_fetch else open_session()
        summary = [] if args.no_fetch else list_recent(session)
    except Exception as e:  # noqa: BLE001 - NSE unreachable must not crash the workflow
        print(f"run_insider_trades: could not fetch the summary list ({e}); keeping the existing history")
        return 0

    cutoff_dt = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=5, minutes=30) - timedelta(days=args.days)
    candidates = [m for m in summary if str(m.get("appId")) not in known_ids
                  and (_broadcast_dt(m.get("broadcastDateTime", "")) or cutoff_dt) >= cutoff_dt]

    board, names = board_map(), name_lookup()
    fresh, failed = [], 0
    for meta in candidates:
        trade = fetch_detail(session, meta)
        time.sleep(0.2)   # a little spacing, same courtesy run_deals.py's historical_deals() and
                          # news_channel.py's Google News fetches already show NSE/Google
        if trade is None:
            failed += 1
            continue
        fresh.append({
            "app_id": trade.app_id, "date": trade.date, "symbol": trade.symbol,
            "name": names.get(trade.symbol, trade.company_name or trade.symbol),
            "board_code": board.get(trade.symbol),
            "person": trade.person, "category": trade.category,
            "transaction_type": trade.transaction_type, "side": trade.side,
            "quantity": trade.quantity, "value_cr": round(trade.value_cr, 3), "mode": trade.mode,
            "pre_qty": trade.pre_qty, "pre_pct": trade.pre_pct,
            "post_qty": trade.post_qty, "post_pct": trade.post_pct,
            "broadcast_at": trade.broadcast_at, "regulation": trade.regulation,
        })

    merged = {r["app_id"]: r for r in existing}
    merged.update({r["app_id"]: r for r in fresh})
    cutoff = (datetime.now(timezone.utc).date() - timedelta(days=RETENTION_DAYS)).isoformat()
    kept, dropped = dedupe([r for r in merged.values() if r["date"] >= cutoff])
    dup_ids = {i: d for i, d in {**dup_ids, **dropped}.items() if d >= cutoff}
    rows = sorted(kept, key=lambda r: r["date"], reverse=True)
    no_file = [d for d in (doc.get("dlv_no_file") or []) if d >= cutoff]
    filled = 0
    if session is not None and args.delivery_budget > 0:
        today = (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).date().isoformat()
        filled = add_delivery(rows, no_file, today, lambda day: (time.sleep(0.3), delivery_book(session, day))[1], args.delivery_budget)

    payload = {
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "count": len(rows), "board_count": sum(1 for r in rows if r.get("board_code")),
        "dup_ids": dup_ids,
        "dlv_no_file": sorted(no_file),
        "trades": rows,
    }
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"run_insider_trades: {len(candidates)} candidate(s) in the last {args.days}d, "
          f"{len(fresh)} new ({failed} could not be parsed), {len(rows)} kept after a {RETENTION_DAYS}-day window, {len(dropped)} repeat filing(s) dropped, delivery added to {filled} "
          f"({payload['board_count']} on the board)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
