"""Deep Sweep as an MCP server: the site's own data, for Claude.

    POST /mcp/{key}      MCP over Streamable HTTP (JSON answers, no session), see app/routers/mcp.py

Every tool reads what the website reads: it calls the site's own GET routes inside this process (site_get),
then filters, sorts and trims the answer so a question costs a few kilobytes, not the megabytes the page
loads. Nothing here writes, and only the routes named in DATASETS and in the tools below can be reached.

The tools:
    find_company      look a company up on the board
    company           one company: scorecard, profile, results, guidance, recent activity, report
    deals             bulk and block deals, with who the client is
    insider_trades    insider-trading disclosures
    promoters_buying  companies whose promoters keep buying in the market (the Deals page's summary)
    announcements     NSE filings
    news              the news channel
    list_datasets     everything else on the site, by name
    query             filter, sort and page any of those datasets
"""
from __future__ import annotations

import asyncio
import json
from collections import OrderedDict
from datetime import date, timedelta
from urllib.parse import urlencode

SERVER_INFO = {"name": "deep-sweep", "title": "Deep Sweep", "version": "1.0.0"}
PROTOCOLS = ("2025-06-18", "2025-03-26", "2024-11-05")
INSTRUCTIONS = (
    "Deep Sweep is a research site for Indian listed companies (NSE/BSE), with a smaller US section. "
    "Use find_company to turn a name into a code, then company for one company's full picture. "
    "deals, insider_trades, promoters_buying and announcements cover NSE disclosures; they go back about "
    "three years when date_from is given. news is the news channel. list_datasets names everything else "
    "(movers, sector strength, results preview, FII/DII flows, IPO notes, US data); read those with query. "
    "Money is in rupees crore unless a field says otherwise. Dates are YYYY-MM-DD. Answers are capped: use "
    "the filters, sort and limit instead of asking for everything."
)
MAX_CHARS = 60_000          # one answer, as JSON text
BIG_VALUE = 400             # a field longer than this is left out of a row unless asked for by name


# ---------------------------------------------------------------- the site, called in-process
_json_cache: "OrderedDict[str, tuple[str, object]]" = OrderedDict()
_CACHE_SIZE = 10


class SiteError(Exception):
    pass


async def site_get(app, user: dict | None, path: str, params: dict | None = None):
    """GET one of the site's own routes as `user` and return the parsed JSON. The request never leaves the
    process; the account gate lets it through on scope["mcp_user"], which no outside client can set."""
    qs = urlencode({k: v for k, v in (params or {}).items() if v not in (None, "")})
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "scheme": "https",
             "path": path, "raw_path": path.encode(), "query_string": qs.encode(), "root_path": "",
             "headers": [(b"host", b"mcp.internal")], "client": ("127.0.0.1", 0), "server": ("mcp.internal", 443),
             "state": {}, "mcp_user": user or {"id": 0, "status": "approved", "is_admin": False}}
    sent = {"n": 0}
    out = {"status": 500, "headers": {}, "body": []}

    async def receive():
        sent["n"] += 1
        if sent["n"] == 1:
            return {"type": "http.request", "body": b"", "more_body": False}
        await asyncio.sleep(3600)
        return {"type": "http.disconnect"}

    async def send(msg):
        if msg["type"] == "http.response.start":
            out["status"] = msg["status"]
            out["headers"] = {k.decode().lower(): v.decode() for k, v in msg.get("headers", [])}
        elif msg["type"] == "http.response.body":
            out["body"].append(msg.get("body", b""))

    await app(scope, receive, send)
    if out["status"] == 404:
        raise SiteError("not found")
    if out["status"] != 200:
        raise SiteError(f"the site answered {out['status']} for {path}")
    key, etag = f"{path}?{qs}", out["headers"].get("etag")
    hit = _json_cache.get(key)
    if etag and hit and hit[0] == etag:
        _json_cache.move_to_end(key)
        return hit[1]
    try:
        doc = json.loads(b"".join(out["body"]))
    except ValueError:
        raise SiteError(f"{path} did not return JSON")
    if etag:
        _json_cache[key] = (etag, doc)
        while len(_json_cache) > _CACHE_SIZE:
            _json_cache.popitem(last=False)
    return doc


# ---------------------------------------------------------------- datasets
# name -> path, where the rows are in the answer, what the rows are, and how to read them.
#   rows   dotted path to a list of rows; "" for the whole answer
#   map    dotted path to an object keyed by company code or symbol (one entry per company)
#   sym    the fields that hold a company's code or symbol
#   date   the row's date field, for date_from / date_to
#   sort   the order rows come in when none is asked for ("-field" is biggest or latest first)
def _d(path, about, rows=None, map=None, sym=("symbol", "code", "board_code"), date=None, sort=None, params=None, cols=None):
    return {"path": path, "about": about, "rows": rows, "map": map, "sym": sym, "date": date, "sort": sort,
            "params": params or {}, "cols": cols}


DATASETS = {
    "board": _d("/api/companies", "The board: screened Indian companies with score, sector, theme, market cap, ROCE, ROE, PE, "
                "shareholding and the moat and risk notes.", rows="", sym=("code", "nse_code"), sort="-final_score", params={"market": "in"}),
    "board_us": _d("/api/companies", "The US board: screened US companies, same fields as the Indian board.", rows="",
                   sym=("code", "nse_code"), sort="-final_score", params={"market": "us"}),
    "today": _d("/api/today", "What happened on board companies in the last three sessions: filings, insider trades, price moves.",
                rows="companies", sym=("code",), sort="-rank"),
    "movers": _d("/api/movers", "Stocks that moved 4% or more in the latest session, with the disclosed reason if any.",
                 rows="snapshot.moves", sort="-pct_change"),
    "price_alerts": _d("/api/alerts", "New highs and lows in the latest session (1 day to 1 year windows), with volume against normal.",
                       rows="sessions.0.items", sort="-vol_x"),
    "highs_52w": _d("/api/market/trending", "Stocks at a 52-week high.", rows="groups.high_52w", sort="-chg_pct"),
    "lows_52w": _d("/api/market/trending", "Stocks at a 52-week low.", rows="groups.low_52w", sort="chg_pct"),
    "highs_1m": _d("/api/market/trending", "Stocks at a one-month high.", rows="groups.high_1m", sort="-chg_pct"),
    "lows_1m": _d("/api/market/trending", "Stocks at a one-month low.", rows="groups.low_1m", sort="chg_pct"),
    "indices": _d("/api/market/indices", "Nifty and Sensex: last, change, day range.", rows="items", sym=("key",)),
    "fii_dii": _d("/api/fii-dii", "Daily FII and DII buying, selling and net, in rupees crore.", rows="rows", date="date", sort="-date"),
    "margin_trading": _d("/api/marginpulse", "Margin trading (MTF) book by stock: funded value, change, and what the leverage is doing.",
                         rows="rows", cols="columns", sym=("sym",)),
    "sector_strength": _d("/api/sector-strength", "Sector and theme strength: 1 to 5 session returns, breadth, trend and money flow. "
                          "Ask for the field 'stocks' to get a sector's members.", rows="sectors", sym=("slug",)),
    "sector_research": _d("/api/sectors", "Weekly sector research editions: one-line view, KPIs and the latest developments.",
                          rows="sectors", sym=("slug",), date="updated", sort="-updated"),
    "results_upcoming": _d("/api/results-preview", "Results due soon, with the predicted chance of faster growth, higher profit and a "
                           "positive price reaction.", rows="upcoming", date="date", sort="date"),
    "results_recent": _d("/api/results-preview", "Results already reported: growth, and how the price reacted.", rows="recent",
                         date="date", sort="-date"),
    "results_calendar": _d("/api/results-calendar-in", "Board meetings for results: date, status and the outcome filing.", rows="events",
                           date="date", sort="-date"),
    "ipo_reports": _d("/api/ipo-reports", "IPO notes: price band, dates, a one-line view and the verdict.", rows="reports",
                      date="open_date", sort="-open_date"),
    "deals": _d("/api/deals", "Bulk and block deals, recent feed (about four months). The deals tool also reaches the history.",
                rows="deals", date="date", sort="-date"),
    "insider_trades": _d("/api/insider-trades", "Insider-trading disclosures, recent feed. The insider_trades tool also reaches the history.",
                         rows="trades", date="date", sort="-date"),
    "announcements": _d("/api/announcements", "NSE filings, recent feed. The announcements tool also reaches the history.",
                        rows="announcements", date="date", sort="-filed_at"),
    "news": _d("/api/news-channel", "The news channel: headlines by country and sector, with the companies named.", rows="items",
               date="published", sort="-published", sym=()),
    "financials": _d("/api/results-in", "Quarterly and annual results by company.", map="companies"),
    "company_profile": _d("/api/company-profile-in", "Company profile: about, pros and cons, balance sheet, cash flow, ratios, "
                          "shareholding, growth.", map="companies"),
    "guidance": _d("/api/guidance-in", "Management guidance statements from earnings calls, by company.", map="companies"),
    "transcripts": _d("/api/transcripts-in", "Earnings-call transcripts on file, by company (dates and sources).", map="companies"),
    "research_reports": _d("/api/reports", "Deep-dive research reports: one-line view, fair value range and flags, by company code.", map=""),
    "us_insider": _d("/api/insider-us", "US insider transactions (SEC Form 4).", rows="transactions", date="trade_date", sort="-trade_date"),
    "us_announcements": _d("/api/announcements-us", "US company filings (SEC 8-K).", rows="announcements", date="date", sort="-date"),
    "us_news": _d("/api/news-us", "News on US board companies.", rows="items", date="datetime", sort="-datetime"),
    "us_ipo": _d("/api/ipo-us", "Upcoming and recent US IPOs.", rows="items"),
    "us_earnings": _d("/api/earnings-us", "US earnings history and next dates, by ticker.", map="companies"),
    "us_fundamentals": _d("/api/fundamentals-us", "US fundamentals, by ticker.", map="companies"),
    "us_analysts": _d("/api/analysts-us", "US analyst ratings and targets, by ticker.", map="companies"),
    "us_short_interest": _d("/api/short-us", "US short interest, by ticker.", map="companies"),
    "us_performance": _d("/api/performance-us", "US price performance, by ticker.", map="companies"),
    "us_institutions": _d("/api/institutions-us", "US institutional holders (13F), by ticker.", map="companies"),
    "us_institutions_flow": _d("/api/institutions-flow-us", "US institutional buying and selling by quarter, by ticker.", map="companies"),
}


# ---------------------------------------------------------------- reading rows
def _dig(doc, path: str):
    for k in [x for x in (path or "").split(".") if x]:
        if isinstance(doc, list):
            i = int(k)
            doc = doc[i] if i < len(doc) else None
        elif isinstance(doc, dict):
            doc = doc.get(k)
        else:
            return None
    return doc


def _size(v) -> int:
    return len(json.dumps(v, ensure_ascii=False, default=str))


def _text(row: dict) -> str:
    parts = []
    for v in row.values():
        if isinstance(v, (str, int, float)):
            parts.append(str(v))
        elif isinstance(v, list):
            parts += [str(x) for x in v if isinstance(x, (str, int, float))]
    return " ".join(parts).lower()


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _match(row: dict, field: str, want) -> bool:
    got = row.get(field)
    if isinstance(want, dict):
        if "contains" in want and str(want["contains"]).lower() not in json.dumps(got, ensure_ascii=False, default=str).lower():
            return False
        n = _num(got)
        for op, ok in (("min", lambda a, b: a >= b), ("max", lambda a, b: a <= b)):
            if op in want:
                lim = _num(want[op])
                if lim is not None:
                    if n is None or not ok(n, lim):
                        return False
                elif got is None or not ok(str(got), str(want[op])):
                    return False
        return True
    if isinstance(got, list):
        return any(str(x).lower() == str(want).lower() for x in got)
    if isinstance(want, bool) or isinstance(got, bool):
        return bool(got) == bool(want)
    if _num(want) is not None and _num(got) is not None:
        return _num(got) == _num(want)
    return str(got or "").lower() == str(want).lower()


def _sort(rows: list, key: str | None) -> list:
    if not key:
        return rows
    desc, field = key.startswith("-"), key.lstrip("-")
    have = [r for r in rows if r.get(field) is not None]
    rest = [r for r in rows if r.get(field) is None]
    try:
        have.sort(key=lambda r: (_num(r[field]) is None, _num(r[field]) if _num(r[field]) is not None else str(r[field]).lower()),
                  reverse=desc)
    except TypeError:
        have.sort(key=lambda r: str(r[field]).lower(), reverse=desc)
    return have + rest


def select(rows: list, spec: dict, a: dict) -> dict:
    """The page of `rows` that the arguments ask for: filtered, sorted, cut to limit, big fields left out."""
    rows = [r for r in rows if isinstance(r, dict)]
    sym = str(a.get("symbol") or "").strip().upper()
    if sym:
        rows = [r for r in rows if any(str(r.get(f) or "").upper() == sym for f in spec["sym"])]
    q = str(a.get("search") or "").strip().lower()
    if q:
        rows = [r for r in rows if q in _text(r)]
    df, dt, dfield = a.get("date_from"), a.get("date_to"), spec.get("date")
    if dfield and (df or dt):
        rows = [r for r in rows if r.get(dfield) and (not df or str(r[dfield])[:10] >= df) and (not dt or str(r[dfield])[:10] <= dt)]
    for field, want in (a.get("where") or {}).items():
        rows = [r for r in rows if _match(r, field, want)]
    rows = _sort(rows, a.get("sort") or spec.get("sort"))
    total = len(rows)
    offset = max(0, int(a.get("offset") or 0))
    limit = max(1, min(int(a.get("limit") or 20), 200))
    page = rows[offset:offset + limit]
    fields = a.get("fields") or None
    left_out: set = set()

    def shape(r):
        if fields and fields != ["*"]:
            return {f: r.get(f) for f in fields}
        if fields == ["*"]:
            return r
        out = {}
        for k, v in r.items():
            if isinstance(v, (dict, list, str)) and _size(v) > BIG_VALUE:
                left_out.add(k)
            else:
                out[k] = v
        return out

    shaped = [shape(r) for r in page]
    while len(shaped) > 1 and _size(shaped) > MAX_CHARS:
        shaped = shaped[:max(1, len(shaped) // 2)]
    res = {"total": total, "returned": len(shaped), "offset": offset, "rows": shaped}
    if offset + len(shaped) < total:
        res["more"] = f"{total - offset - len(shaped)} more rows: raise offset to {offset + len(shaped)}, or narrow the filters"
    if left_out:
        res["fields_left_out"] = sorted(left_out)
        res["note"] = "Long fields were left out; name them in `fields` to get them."
    return res


def shrink(v, budget: int = MAX_CHARS):
    """One company's entry, cut to fit: the biggest values are replaced by their size until it does."""
    if _size(v) <= budget or not isinstance(v, dict):
        return v
    out = dict(v)
    for k in sorted(out, key=lambda k: -_size(out[k])):
        if _size(out) <= budget:
            break
        val = out[k]
        if isinstance(val, list) and len(val) > 12:
            out[k] = val[:12] + [f"... {len(val) - 12} more"]
        elif isinstance(val, dict):
            out[k] = shrink(val, max(2000, budget // 4))
        if _size(out[k]) > budget // 2:
            out[k] = f"<left out: {_size(val)} characters; ask for it alone with fields>"
    return out


# ---------------------------------------------------------------- tools
class Ctx:
    def __init__(self, app, user):
        self.app, self.user = app, user

    async def get(self, path, params=None):
        return await site_get(self.app, self.user, path, params)

    async def rows(self, name: str) -> list:
        spec = DATASETS[name]
        doc = await self.get(spec["path"], spec["params"])
        rows = _dig(doc, spec["rows"]) if spec["rows"] is not None else None
        if spec["cols"] and isinstance(rows, list):
            cols = _dig(doc, spec["cols"]) or []
            rows = [dict(zip(cols, r)) for r in rows if isinstance(r, list)]
        return rows if isinstance(rows, list) else []


async def _resolve(ctx: Ctx, text: str, market: str = "in") -> dict | None:
    """The board company a code, symbol or name means, or None."""
    t = (text or "").strip()
    if not t:
        return None
    board = await ctx.rows("board_us" if market == "us" else "board")
    up, low = t.upper(), t.lower()
    for r in board:
        if up in (str(r.get("code") or "").upper(), str(r.get("nse_code") or "").upper()):
            return r
    hits = [r for r in board if low in str(r.get("name") or "").lower()]
    return min(hits, key=lambda r: len(r.get("name") or "")) if hits else None


async def t_find_company(ctx: Ctx, a: dict) -> dict:
    q = str(a.get("query") or "").strip().lower()
    if not q:
        raise ValueError("query is required")
    market = "us" if str(a.get("market") or "in").lower() == "us" else "in"
    board = await ctx.rows("board_us" if market == "us" else "board")
    words = q.split()
    keys = ("code", "nse_code", "name", "sector", "theme")
    hits = [r for r in board if all(w in " ".join(str(r.get(k) or "") for k in keys).lower() for w in words)]
    hits.sort(key=lambda r: (q not in (str(r.get("code") or "").lower(), str(r.get("nse_code") or "").lower()),
                             not str(r.get("name") or "").lower().startswith(q), -(r.get("final_score") or 0)))
    keep = ("code", "nse_code", "name", "sector", "theme", "cap_tier", "market_cap_cr", "final_score", "price", "pe", "roce_pct")
    out = {"total": len(hits), "rows": [{k: r.get(k) for k in keep} for r in hits[:int(a.get("limit") or 15)]]}
    if not hits:
        out["note"] = ("Not on the board. Deals, insider trades and announcements cover every NSE company: "
                       "pass the NSE symbol to those tools directly.")
    return out


SECTIONS = ("scorecard", "profile", "financials", "guidance", "activity", "report", "transcripts")


async def t_company(ctx: Ctx, a: dict) -> dict:
    text = str(a.get("company") or "").strip()
    if not text:
        raise ValueError("company is required")
    market = "us" if str(a.get("market") or "in").lower() == "us" else "in"
    want = [s for s in (a.get("sections") or ("scorecard", "profile", "financials", "activity")) if s in SECTIONS]
    row = await _resolve(ctx, text, market)
    code = (row or {}).get("code") or text.upper()
    symbol = (row or {}).get("nse_code") or code
    out: dict = {"code": code, "symbol": symbol, "on_board": bool(row)}

    async def entry(name):
        spec = DATASETS[name]
        m = _dig(await ctx.get(spec["path"], spec["params"]), spec["map"]) or {}
        return m.get(code) or m.get(symbol) or m.get(str(code).upper())

    if market == "us":
        out["scorecard"] = row
        for name in ("us_fundamentals", "us_earnings", "us_analysts", "us_short_interest", "us_performance"):
            out[name[3:]] = shrink(await entry(name), 9000)
        return out
    per = max(5000, (MAX_CHARS - 4000) // max(1, len(want)))
    if "scorecard" in want:
        out["scorecard"] = row or "not on the board"
    if "profile" in want:
        out["profile"] = shrink(await entry("company_profile"), per)
    if "financials" in want:
        out["financials"] = shrink(await entry("financials"), per)
    if "guidance" in want:
        out["guidance"] = shrink(await entry("guidance"), per)
    if "transcripts" in want:
        out["transcripts"] = shrink(await entry("transcripts"), per)
    if "report" in want:
        out["report"] = await entry("research_reports")
    if "activity" in want:
        try:
            act = await ctx.get(f"/api/company-activity-in/{symbol}")
            n = int(a.get("activity_limit") or 12)
            out["activity"] = {"since": act.get("since"),
                               **{k: {"total": len(act.get(k) or []), "latest": [
                                   {f: v for f, v in r.items() if not (isinstance(v, (str, list, dict)) and _size(v) > 600)}
                                   for r in (act.get(k) or [])[:n]]} for k in ("announcements", "deals", "insider", "news")}}
        except SiteError:
            out["activity"] = None
    return out


def _since(a: dict, feed_from: str | None) -> bool:
    """True when the request reaches further back than the recent feed, so the history has to answer it."""
    return bool(a.get("date_from") and feed_from and a["date_from"] < feed_from)


async def _history(ctx: Ctx, kind: str, a: dict, params: dict) -> dict | None:
    res = await ctx.get(f"/api/disclosures/{kind}", {
        "from": a["date_from"], "to": a.get("date_to") or date.today().isoformat(), "q": a.get("symbol") or a.get("search") or "",
        "limit": max(1, min(int(a.get("limit") or 20), 200)), "offset": max(0, int(a.get("offset") or 0)), **params})
    if not res.get("available"):
        return None
    rows = res.get("rows") or []
    sym = str(a.get("symbol") or "").upper()
    if sym:                              # the history searches names too: keep the symbol itself
        rows = [r for r in rows if str(r.get("symbol") or "").upper() == sym] or rows
    return {"source": "three-year history", "total": res.get("total"), "returned": len(rows), "rows": rows,
            "on_file": [res.get("first"), res.get("last")]}


WHO = ("promoter", "insider", "mf", "fpi", "insurance", "bank", "fund", "trader", "broker", "company", "huf", "trust", "person")
DEAL_SORTS = {"date": "-date", "value": "-value_cr", "quantity": "-quantity", "price": "-price"}


async def t_deals(ctx: Ctx, a: dict) -> dict:
    doc = await ctx.get("/api/deals")
    if _since(a, doc.get("from_date")):
        sort = a.get("sort") or "date"
        hist = await _history(ctx, "deals", a, {
            "type": a.get("kind") or "", "side": (a.get("side") or "").upper(), "who": a.get("who") or "",
            "minv": a.get("min_value_cr") or "", "minq": a.get("min_quantity") or "",
            "sort": {"quantity": "qty"}.get(sort, sort), "clean": "" if a.get("include_round_trips") else "1"})
        if hist:
            return hist
    rows = doc.get("deals") or []
    if not a.get("include_round_trips"):
        from . import deal_clients as DC
        net: dict = {}
        for d in rows:
            g = net.setdefault((d.get("date"), d.get("symbol"), d.get("client") or ""), {"BUY": 0.0, "SELL": 0.0})
            if d.get("side") in g:
                g[d["side"]] += d.get("quantity") or 0
        flat = {k for k, g in net.items() if g["BUY"] > 0 and g["SELL"] > 0 and abs(g["BUY"] - g["SELL"]) < 0.25 * (g["BUY"] + g["SELL"])}
        rows = [d for d in rows if (d.get("date"), d.get("symbol"), d.get("client") or "") not in flat]
    where = {}
    if a.get("side"):
        where["side"] = str(a["side"]).upper()
    if a.get("who"):
        where["who"] = a["who"]
    if a.get("client"):
        where["client"] = {"contains": a["client"]}
    if a.get("min_value_cr"):
        where["value_cr"] = {"min": a["min_value_cr"]}
    if a.get("min_quantity"):
        where["quantity"] = {"min": a["min_quantity"]}
    if a.get("kind"):
        rows = [d for d in rows if d.get("kind") in (a["kind"], "both")]
    res = select(rows, DATASETS["deals"], {**a, "where": where, "sort": DEAL_SORTS.get(a.get("sort") or "date", "-date")})
    res["source"] = f"recent feed, {doc.get('from_date')} to {doc.get('to_date')}; pass an earlier date_from for the three-year history"
    res["who_key"] = "who: promoter / insider come from the company's own insider filings, trader from same-day buying and selling, the rest from the client's name"
    return res


async def t_insider(ctx: Ctx, a: dict) -> dict:
    doc = await ctx.get("/api/insider-trades")
    rows = doc.get("trades") or []
    feed_from = min((r.get("date") for r in rows if r.get("date")), default=None)
    if _since(a, feed_from):
        hist = await _history(ctx, "ins", a, {"cat": a.get("category") or "", "mode": a.get("mode") or "",
                                               "sort": "value" if a.get("sort") == "value" else "date"})
        if hist:
            return hist
    where = {}
    for arg, field in (("side", "side"), ("category", "category"), ("mode", "mode")):
        if a.get(arg):
            where[field] = {"contains": a[arg]} if arg != "side" else str(a[arg]).upper()
    if a.get("person"):
        where["person"] = {"contains": a["person"]}
    if a.get("min_value_cr"):
        where["value_cr"] = {"min": a["min_value_cr"]}
    if a.get("promoters_only"):
        rows = [r for r in rows if "promoter" in str(r.get("category") or "").lower()]
    res = select(rows, DATASETS["insider_trades"], {**a, "where": where, "sort": "-value_cr" if a.get("sort") == "value" else "-date"})
    res["source"] = f"recent feed from {feed_from}; pass an earlier date_from for the three-year history"
    res["dlv_key"] = "dlv = [shares traded, shares delivered] on NSE that day, on market trades"
    return res


async def t_promoters_buying(ctx: Ctx, a: dict) -> dict:
    """The Deals page's "Promoters buying repeatedly": promoters bought in the open market on at least
    min_days different days in the recent feed, and no promoter sold in the market."""
    rows = (await ctx.get("/api/insider-trades")).get("trades") or []
    min_days = max(1, int(a.get("min_days") or 3))
    by: dict = {}
    sold = set()
    for t in rows:
        if "promoter" not in str(t.get("category") or "").lower():
            continue
        if t.get("side") == "SELL" and t.get("mode") == "Market Sale":
            sold.add(t.get("symbol"))
        elif t.get("side") == "BUY" and t.get("mode") == "Market Purchase":
            by.setdefault(t.get("symbol"), []).append(t)
    since = (date.today() - timedelta(days=int(a["bought_within_days"]))).isoformat() if a.get("bought_within_days") else ""
    out = []
    for sym, ts in by.items():
        days = sorted({t["date"] for t in ts if t.get("date")}, reverse=True)
        if sym in sold or len(days) < min_days or (since and days[0] < since):
            continue
        if a.get("board_only") and not ts[0].get("board_code"):
            continue
        people: dict = {}
        for t in ts:
            people[t.get("person") or "-"] = people.get(t.get("person") or "-", 0) + (t.get("value_cr") or 0)
        dq, dd, dt = {}, {}, {}
        for t in ts:
            dlv = t.get("dlv")
            if dlv and dlv[1] and dlv[1] > 0:
                dq[t["date"]] = dq.get(t["date"], 0) + (t.get("quantity") or 0)
                dd[t["date"]], dt[t["date"]] = dlv[1], dlv[0]
        delivered, traded = sum(dd.values()), sum(dt.values())
        value = sum(t.get("value_cr") or 0 for t in ts)
        if a.get("min_value_cr") and value < float(a["min_value_cr"]):
            continue
        out.append({"symbol": sym, "name": ts[0].get("name"), "on_board": bool(ts[0].get("board_code")),
                    "buying_days": len(days), "last_bought": days[0], "first_bought": days[-1],
                    "promoters": sorted(people, key=lambda p: -people[p]), "quantity": sum(t.get("quantity") or 0 for t in ts),
                    "value_cr": round(value, 3),
                    "pct_of_delivery": round(sum(dq.values()) / delivered * 100, 2) if delivered else None,
                    "delivery_pct_of_volume": round(min(100, delivered / traded * 100), 1) if traded else None})
    key = {"value": "value_cr", "days": "buying_days", "delivery": "pct_of_delivery"}.get(a.get("sort") or "", "last_bought")
    out.sort(key=lambda r: ((r[key] is not None), r[key] if r[key] is not None else 0, r["value_cr"]), reverse=True)
    limit = max(1, min(int(a.get("limit") or 30), 200))
    return {"total": len(out), "returned": min(limit, len(out)), "rows": out[:limit],
            "rule": f"promoter market purchases on {min_days}+ different days in the recent feed, and no promoter market sale",
            "key": "pct_of_delivery = the promoters' buying as a share of all shares delivered on NSE on their buying days"}


async def t_announcements(ctx: Ctx, a: dict) -> dict:
    doc = await ctx.get("/api/announcements")
    material = a.get("material_only", True) and not a.get("category")
    if _since(a, doc.get("from_date")):
        hist = await _history(ctx, "ann", a, {"cat": a.get("category") or "", "material": "1" if material else ""})
        if hist:
            return hist
    rows = doc.get("announcements") or []
    if material:
        rows = [r for r in rows if (r.get("weight") or 0) >= 3]
    if a.get("board_only"):
        rows = [r for r in rows if r.get("board_code")]
    where = {"kind": a["category"]} if a.get("category") else {}
    res = select(rows, DATASETS["announcements"], {**a, "where": where, "fields": a.get("fields") or [
        "date", "filed_at", "symbol", "name", "board_code", "kind", "category", "summary", "url",
        "order_cr", "order_pct", "order_months", "move_pct", "move_excess"]})
    res["source"] = f"recent feed, {doc.get('from_date')} to {doc.get('to_date')}; pass an earlier date_from for the three-year history"
    return res


async def t_news(ctx: Ctx, a: dict) -> dict:
    rows = await ctx.rows("news")
    where = {}
    if a.get("country"):
        where["country"] = str(a["country"]).lower()
    if a.get("sector"):
        where["sectors"] = {"contains": a["sector"]}
    if a.get("price_moving_only"):
        where["price_move"] = True
    sym = str(a.get("symbol") or "").strip()
    args = {**a, "symbol": "", "where": where, "fields": a.get("fields") or ["published", "title", "source", "country", "sectors", "companies", "price_move", "link"]}
    if sym:
        rows = [r for r in rows if sym.lower() in json.dumps(r.get("companies") or [], ensure_ascii=False).lower()]
    return select(rows, DATASETS["news"], args)


async def t_list_datasets(ctx: Ctx, a: dict) -> dict:
    out = []
    for name, spec in DATASETS.items():
        item = {"dataset": name, "about": spec["about"], "kind": "one entry per company: pass symbol" if spec["map"] is not None else "rows"}
        if a.get("with_fields") and spec["rows"] is not None:
            try:
                rows = await ctx.rows(name)
                item["rows"] = len(rows)
                item["fields"] = list(rows[0]) if rows and isinstance(rows[0], dict) else []
            except SiteError as e:
                item["error"] = str(e)
        out.append(item)
    return {"datasets": out}


async def t_query(ctx: Ctx, a: dict) -> dict:
    name = a.get("dataset")
    if name not in DATASETS:
        raise ValueError(f"unknown dataset {name!r}; call list_datasets")
    spec = DATASETS[name]
    if spec["map"] is None:
        return select(await ctx.rows(name), spec, a)
    m = _dig(await ctx.get(spec["path"], spec["params"]), spec["map"]) or {}
    sym = str(a.get("symbol") or "").strip()
    if not sym:
        keys = sorted(m)
        return {"companies": len(keys), "symbols": keys[:400], "note": "Pass `symbol` to read one company's entry."}
    entry = m.get(sym) or m.get(sym.upper())
    if entry is None:
        row = await _resolve(ctx, sym, "us" if name.startswith("us_") else "in")
        entry = row and (m.get(row.get("code")) or m.get(row.get("nse_code")))
    if entry is None:
        return {"symbol": sym, "found": False, "note": "No entry for this company in this dataset."}
    fields = a.get("fields")
    if fields and isinstance(entry, dict):
        entry = {f: entry.get(f) for f in fields}
    return {"symbol": sym, "found": True, "entry": shrink(entry)}


def _obj(props: dict, required: tuple = ()) -> dict:
    return {"type": "object", "properties": props, "required": list(required), "additionalProperties": False}


S, N, B = {"type": "string"}, {"type": "number"}, {"type": "boolean"}
PAGE = {"limit": {"type": "integer", "description": "Rows to return, 1 to 200. Default 20."},
        "offset": {"type": "integer", "description": "Rows to skip, for the next page."}}
DATES = {"date_from": {"type": "string", "description": "Earliest date, YYYY-MM-DD. A date before the recent feed switches to the three-year history."},
         "date_to": {"type": "string", "description": "Latest date, YYYY-MM-DD."}}
SYMBOL = {"type": "string", "description": "NSE symbol, e.g. MARSONS. Works for any listed company, on the board or not."}

TOOLS = [
    ("find_company", "Find a company on the Deep Sweep board by name, code, sector or theme. Returns its code, score and key numbers.",
     _obj({"query": {"type": "string", "description": "Name, symbol, sector or theme words."},
           "market": {"type": "string", "enum": ["in", "us"], "description": "India (default) or US."},
           "limit": {"type": "integer"}}, ("query",)), t_find_company),
    ("company", "One company's full picture: board scorecard (score, moat and risk notes), profile, quarterly and annual financials, "
     "management guidance, recent deals, insider trades, filings and news, and the research report.",
     _obj({"company": {"type": "string", "description": "Code, NSE symbol or name."},
           "market": {"type": "string", "enum": ["in", "us"]},
           "sections": {"type": "array", "items": {"type": "string", "enum": list(SECTIONS)},
                        "description": "Which parts to return. Default: scorecard, profile, financials, activity."},
           "activity_limit": {"type": "integer", "description": "Latest items per activity list. Default 12."}}, ("company",)), t_company),
    ("deals", "Bulk and block deals on NSE, each with who the client is (promoter, mutual fund, foreign investor, same-day trader...). "
     "Same-day round trips are hidden unless asked for.",
     _obj({"symbol": SYMBOL, "search": {"type": "string", "description": "Words in the symbol, company or client."},
           "client": {"type": "string", "description": "Part of the client's name."},
           "who": {"type": "string", "enum": list(WHO), "description": "Kind of client."},
           "side": {"type": "string", "enum": ["BUY", "SELL"]}, "kind": {"type": "string", "enum": ["bulk", "block"]},
           "min_value_cr": N, "min_quantity": N, "include_round_trips": B,
           "sort": {"type": "string", "enum": ["date", "value", "quantity", "price"], "description": "Biggest or latest first. Default date."},
           **DATES, **PAGE}), t_deals),
    ("insider_trades", "Insider-trading disclosures (promoters, directors, KMPs): who traded, how (market purchase, warrant conversion, "
     "pledge...), quantity, value and holding before and after.",
     _obj({"symbol": SYMBOL, "search": S, "person": S, "side": {"type": "string", "enum": ["BUY", "SELL"]},
           "category": {"type": "string", "description": "e.g. Promoter, Promoter Group, Director, KMP."},
           "mode": {"type": "string", "description": "e.g. Market Purchase, Market Sale, Preferential Offer."},
           "promoters_only": B, "min_value_cr": N, "sort": {"type": "string", "enum": ["date", "value"]}, **DATES, **PAGE}), t_insider),
    ("promoters_buying", "Companies whose promoters keep buying their own stock in the open market: bought on several different days "
     "recently, with no promoter market sale. Includes the buying as a share of delivered volume.",
     _obj({"min_days": {"type": "integer", "description": "Fewest different buying days. Default 3."},
           "bought_within_days": {"type": "integer", "description": "Keep only companies last bought within this many days."},
           "min_value_cr": N, "board_only": B, "sort": {"type": "string", "enum": ["latest", "value", "days", "delivery"]},
           "limit": {"type": "integer"}}), t_promoters_buying),
    ("announcements", "NSE corporate filings, classified: results, order win, M&A, fundraise, capital action, rating change, management "
     "change, capacity or plant, agreement, regulatory or legal. Order wins carry the order's size against sales.",
     _obj({"symbol": SYMBOL, "search": {"type": "string", "description": "Words in the company or the summary."},
           "category": {"type": "string", "enum": ["results", "order win", "M&A", "fundraise", "capital action", "rating change",
                                                   "management change", "capacity or plant", "agreement", "regulatory or legal",
                                                   "investor meeting", "exchange query", "other disclosure"]},
           "material_only": {"type": "boolean", "description": "Leave out investor-meeting notices and routine disclosures. Default true."},
           "board_only": B, **DATES, **PAGE}), t_announcements),
    ("news", "The news channel: recent headlines by country and sector, with the listed companies each one names.",
     _obj({"search": S, "symbol": {"type": "string", "description": "A company named in the story."},
           "sector": S, "country": {"type": "string", "description": "Two-letter code, e.g. in, us, cn."},
           "price_moving_only": B, **DATES, **PAGE}), t_news),
    ("list_datasets", "Everything else on the site, by dataset name: market movers, new highs and lows, sector strength and research, "
     "results preview and calendar, FII/DII flows, margin trading, IPO notes, guidance, transcripts and the US data. Read them with query.",
     _obj({"with_fields": {"type": "boolean", "description": "Also list each dataset's row count and field names (slower)."}}), t_list_datasets),
    ("query", "Read any dataset from list_datasets: filter, sort and page its rows, or read one company's entry.",
     _obj({"dataset": {"type": "string", "enum": list(DATASETS)}, "symbol": {"type": "string", "description": "Company code or symbol."},
           "search": {"type": "string", "description": "Words anywhere in the row."},
           "where": {"type": "object", "description": "Field filters: {\"sector\": \"Defence Electronics\"} for equals, "
                     "{\"final_score\": {\"min\": 80}, \"pe\": {\"max\": 30}} for ranges, {\"name\": {\"contains\": \"steel\"}} for part of a text."},
           "sort": {"type": "string", "description": "Field to sort by; put - in front for biggest or latest first, e.g. -market_cap_cr."},
           "fields": {"type": "array", "items": S, "description": "Fields to return. [\"*\"] returns everything, including long fields."},
           **DATES, **PAGE}, ("dataset",)), t_query),
]
_BY_NAME = {name: fn for name, _, _, fn in TOOLS}


def tool_list() -> list:
    return [{"name": name, "description": about, "inputSchema": schema,
             "annotations": {"readOnlyHint": True, "openWorldHint": False}} for name, about, schema, _ in TOOLS]


async def call_tool(app, user, name: str, args: dict) -> dict:
    fn = _BY_NAME.get(name)
    if fn is None:
        return {"content": [{"type": "text", "text": f"Unknown tool: {name}"}], "isError": True}
    try:
        res = await fn(Ctx(app, user), args or {})
    except (ValueError, TypeError, KeyError, SiteError) as e:
        return {"content": [{"type": "text", "text": f"{type(e).__name__}: {e}"}], "isError": True}
    text = json.dumps(res, ensure_ascii=False, separators=(",", ":"), default=str)
    if len(text) > MAX_CHARS * 2:
        text = text[:MAX_CHARS * 2] + ' ... (cut: narrow the filters or lower the limit)'
    return {"content": [{"type": "text", "text": text}]}


async def handle(app, user, msg: dict) -> dict | None:
    """One JSON-RPC message in, its answer out (None for a notification)."""
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0":
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
    mid, method, params = msg.get("id"), msg.get("method"), msg.get("params") or {}
    if "id" not in msg:
        return None
    if method == "initialize":
        want = params.get("protocolVersion")
        result = {"protocolVersion": want if want in PROTOCOLS else PROTOCOLS[0], "capabilities": {"tools": {"listChanged": False}},
                  "serverInfo": SERVER_INFO, "instructions": INSTRUCTIONS}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": tool_list()}
    elif method == "tools/call":
        result = await call_tool(app, user, params.get("name"), params.get("arguments") or {})
    elif method in ("resources/list", "prompts/list"):
        result = {method.split("/")[0]: []}
    else:
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Method not found: {method}"}}
    return {"jsonrpc": "2.0", "id": mid, "result": result}
