"""
Bulk & block deals, and corporate announcements -- the same dashboard
section (both are "who's doing what, disclosed" signals from NSE).

GET /api/deals            every deal on record (scripts/run_deals.py),
                          newest first -- symbol, client, side, quantity,
                          price, value, and the board code when the symbol
                          is on this board
GET /api/fii-dii          India board: daily FII/FPI and DII cash-market flow, NSE's
                          own combined report (scripts/run_fii_dii.py), newest first --
                          buy/sell/net value in crore for each, one row per session
GET /api/announcements    every non-routine filing on record
                          (scripts/run_announcements.py), newest first --
                          category, a one-line summary, the filing PDF, and
                          the board code when the symbol is on this board
GET /api/disclosures/{deals|ann|ins}?from=&to=  ~3 years of the three tabs above, paged and filtered
                          server-side (app/disclosures_archive.py)
GET /api/results-preview  Results Preview: upcoming results' predicted direction, scorecard, backtest
GET /api/results-preview/reported?date=YYYY-MM-DD  "Just reported" for an earlier filing day (date picker)
GET /api/insider-trades   India board: insider trading & SAST disclosures
                          (scripts/run_insider_trades.py), newest first --
                          promoters/directors/KMPs' own buy/sell/pledge
                          transactions, from NSE's own reports; the
                          "Insider Trading" tab of the same Bulk & Block
                          Deals section (a different SEBI regulation than
                          bulk/block, same "who's doing what, disclosed"
                          shape)
GET /api/insider-us       the US board's counterpart to deals, but a
                          genuinely different signal (SEC Form 4 insider
                          disclosure, not NSE's counterparty-named bulk/
                          block deal disclosure -- see app/movers/
                          insider_us.py's docstring for why) -- every
                          insider transaction on record (scripts/
                          run_insider_us.py), newest first, always
                          board-scoped (SEC has no single market-wide
                          "every insider transaction today" file the way
                          NSE gives one CSV for deals)
GET /api/announcements-us the US board's counterpart to announcements --
                          SEC Form 8-K, genuinely closer to a straight port
                          than insider-us is (see app/movers/
                          announcements_us.py's docstring): 8-K IS the US
                          "material corporate event" filing, with SEC's own
                          structured item codes standing in for NSE's
                          free-text category. Every material 8-K on record
                          (scripts/run_announcements_us.py), newest first,
                          also always board-scoped.
GET /api/earnings-us      the US board's earnings calendar and results --
                          each company's next report date (before open /
                          after close), the estimates, and its last few
                          quarters' EPS actual vs estimate
                          (scripts/run_earnings_us.py, Finnhub free tier)
GET /api/news-us          the US board's recent headlines, newest first, a
                          rolling two weeks (scripts/run_news_us.py, every
                          three hours)
GET /api/institutions-us  institutional ownership from SEC Form 13F -- per
                          company: institutions holding it, share of shares
                          outstanding, top holders (scripts/run_institutions_us.py)
GET /api/institutions-flow-us  quarter-over-quarter new/exited/increased/decreased
                          13F positions (scripts/run_institutions_flow_us.py)
GET /api/fundamentals-us  five fiscal years of revenue, profit, cash flow, debt
                          and equity from SEC XBRL (scripts/run_fundamentals_us.py)
GET /api/analysts-us      analyst coverage and rating counts (scripts/run_analysts_us.py)
GET /api/short-us         FINRA short interest (scripts/run_short_us.py)
GET /api/results-in       India board: last 12 quarters and 8 fiscal years of sales, margin,
                          profit, plus each company's earnings-call list (scripts/run_results_in.py)
GET /api/guidance-in      India board: numeric targets management stated on earnings calls, with the
                          exact sentence, and whether each came true (scripts/run_guidance_in.py)
GET /api/results-calendar-in  India board: each company's next results date (confirmed by NSE notice,
                          expected from last year, or the SEBI deadline) (scripts/run_results_calendar_in.py)
GET /api/company-profile-in  India board company pages: about, pros/cons, balance sheet, cash flow,
                          ratios, quarterly shareholding (scripts/run_results_in.py)
GET /api/company-activity-in/{symbol}  one company's filings, deals and insider trades (company page)
GET /api/logos-in, /api/logo-in/{code}  company logos for the Companies pages (scripts/run_logos_in.py)
GET /api/sector-strength, /api/sector-strength/history  Sector Strength breadth monitor (app/sector_strength.py)
GET /api/sector-strength/daily   ~3 years of each session's sector breadth; /day?slug=&date= one sector's stocks that day
GET /api/transcripts-in   India board: which earnings-call transcripts are on file, per company
GET /api/transcripts-in/{code}  that company's newest calls laid out for reading -- speakers, roles,
                          numbered turns, where the Q&A starts (scripts/run_transcripts_in.py)
GET /api/ipo-us           the US IPO calendar (scripts/run_ipo_us.py)
GET /api/performance-us   return since added and score history per board company
                          (scripts/run_performance_us.py)

Written into backend/data/deals/latest.json,
backend/data/announcements/latest.json, backend/data/insider_trades/latest.json,
backend/data/insider_us/latest.json and backend/data/announcements_us/latest.json, and (earnings)
backend/data/earnings_us/latest.json respectively;
this router only reads them.
"""
import re

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response

from ..json_file import file_response
from ..config import BASE_DIR

router = APIRouter(tags=["deals"])
DATA_FILE = BASE_DIR / "data" / "deals" / "latest.json"
FII_DII_FILE = BASE_DIR / "data" / "fii_dii" / "latest.json"
ANNOUNCEMENTS_FILE = BASE_DIR / "data" / "announcements" / "latest.json"
INSIDER_TRADES_FILE = BASE_DIR / "data" / "insider_trades" / "latest.json"
INSIDER_US_FILE = BASE_DIR / "data" / "insider_us" / "latest.json"
ANNOUNCEMENTS_US_FILE = BASE_DIR / "data" / "announcements_us" / "latest.json"
EARNINGS_US_FILE = BASE_DIR / "data" / "earnings_us" / "latest.json"
NEWS_US_FILE = BASE_DIR / "data" / "news_us" / "latest.json"
INSTITUTIONS_US_FILE = BASE_DIR / "data" / "institutions_us" / "latest.json"
INSTITUTIONS_FLOW_US_FILE = BASE_DIR / "data" / "institutions_us" / "flow.json"
FUNDAMENTALS_US_FILE = BASE_DIR / "data" / "fundamentals_us" / "latest.json"
ANALYSTS_US_FILE = BASE_DIR / "data" / "analysts_us" / "latest.json"
SHORT_US_FILE = BASE_DIR / "data" / "short_us" / "latest.json"
IPO_US_FILE = BASE_DIR / "data" / "ipo_us" / "latest.json"
PERFORMANCE_US_FILE = BASE_DIR / "data" / "performance_us" / "latest.json"
RESULTS_IN_FILE = BASE_DIR / "data" / "results_in" / "latest.json"
GUIDANCE_IN_FILE = BASE_DIR / "data" / "guidance_in" / "latest.json"
RESULTS_CALENDAR_IN_FILE = BASE_DIR / "data" / "results_calendar_in" / "latest.json"
TRANSCRIPTS_IN_DIR = BASE_DIR / "data" / "transcripts_in"


_deals_who: dict = {}


@router.get("/api/deals")
def deals(request: Request):
    """The nightly deals feed, with `who` on every deal: who the client is (app/deal_clients.py), from the
    insider-trades feed, the client's own deals and its name. Built once per change of either file."""
    import gzip
    import json
    from fastapi import Response
    from .. import deal_clients as DC
    try:
        stamp = (DATA_FILE.stat().st_mtime, INSIDER_TRADES_FILE.stat().st_mtime if INSIDER_TRADES_FILE.exists() else 0)
    except OSError:
        return file_response(request, DATA_FILE,
                             {"fetched_at": None, "from_date": None, "to_date": None,
                              "count": 0, "board_count": 0, "deals": []})
    if _deals_who.get("stamp") != stamp:
        doc = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        try:
            trades = json.loads(INSIDER_TRADES_FILE.read_text(encoding="utf-8")).get("trades") or []
        except (OSError, ValueError):
            trades = []
        rows = doc.get("deals") or []
        insiders, traders = DC.insider_index(trades), DC.trader_set(DC.round_trip_counts(rows))
        for d in rows:
            d["who"] = DC.who(d.get("symbol"), d.get("client"), insiders, traders)
        raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        _deals_who.update(stamp=stamp, raw=raw, gz=gzip.compress(raw, 6))
    etag = f'"{int(stamp[0])}-{int(stamp[1])}-who1"'
    headers = {"ETag": etag, "Cache-Control": "private, no-cache", "Vary": "Accept-Encoding"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(_deals_who["gz"], media_type="application/json", headers={**headers, "Content-Encoding": "gzip"})
    return Response(_deals_who["raw"], media_type="application/json", headers=headers)


@router.get("/api/fii-dii")
def fii_dii(request: Request):
    return file_response(request, FII_DII_FILE, {"fetched_at": None, "count": 0, "rows": []})


@router.get("/api/announcements")
def announcements(request: Request):
    return file_response(request, ANNOUNCEMENTS_FILE,
                         {"fetched_at": None, "from_date": None, "to_date": None,
                          "count": 0, "board_count": 0, "announcements": []})


@router.get("/api/announcements/categories")
def announcement_categories():
    """NSE filing categories for the "Get notified" picker (app/filing_alerts.py) -- every one seen so far."""
    from ..filing_alerts import known_categories
    return {"categories": known_categories()}


@router.get("/api/disclosures/{kind}")
def disclosures_history(kind: str, frm: str = Query(..., alias="from"), to: str = Query(...), q: str = "",
                        type: str = "", side: str = "", cat: str = "", mode: str = "", board: int = 0, sort: str = "date",
                        offset: int = 0, limit: int = 200, clean: int = 0, material: int = 0, asc: int = 0,
                        who: str = "", minq: float = 0, minv: float = 0, pmin: float = 0, pmax: float = 0):
    """The Deals page's history (~3 years, app/disclosures_archive.py): one page of deals ("deals"),
    announcements ("ann") or insider trades ("ins") between two dates, with the page's own filters.
    clean=1 leaves out same-day round-trip deals and material=1 the low-weight filings; `hidden` in the
    answer is how many that removed."""
    from .. import disclosures_archive as A
    from ..movers.companies import board_map
    if kind not in ("deals", "ann", "ins"):
        raise HTTPException(status_code=404, detail="unknown kind")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", frm) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", to):
        raise HTTPException(status_code=400, detail="dates as YYYY-MM-DD")
    filters = {"deals": {"kind": type, "side": side}, "ann": {"kind": cat}, "ins": {"transaction_type": type, "category": cat, "mode": mode}}[kind]
    bmap = board_map()
    res = A.query(kind, frm, to, q=q.strip()[:80], filters=filters, board=sorted(bmap) if board else None,
                  sort=sort, offset=max(0, offset), limit=max(1, min(limit, 500)),
                  clean=bool(clean), material=bool(material), asc=bool(asc), who=who[:20] if kind == "deals" else "",
                  minq=minq, minv=minv, pmin=pmin, pmax=pmax)
    for r in res["rows"]:
        r["board_code"] = bmap.get(r.get("symbol"))
    return res


@router.get("/api/results-preview")
def results_preview(request: Request):
    """Results Preview (app/results_preview.py): upcoming results with predicted direction and reasons,
    the live scorecard and the walk-forward backtest."""
    return file_response(request, BASE_DIR / "data" / "results_preview" / "latest.json",
                         {"asof": None, "upcoming": [], "scorecard": {}, "backtest": {}})


@router.get("/api/results-preview/pead")
def results_preview_pead(request: Request):
    """Earnings drift (PEAD) strategy (app/pead.py): live holdings, next-session buys, the backtest."""
    return file_response(request, BASE_DIR / "data" / "results_preview" / "pead.json", {"asof": None, "holdings": [], "trades": []})


@router.get("/api/pead/calc")
def pead_calc(q: str = Query(..., min_length=1, max_length=60)):
    """SRWD SUE and EAR calculators (india_pead_screener's SQLite): a company's next-quarter expectation, its
    scored history, and the current Q5 entry levels."""
    from .. import pead_store
    return pead_store.calc(q)


@router.get("/api/pead/q5")
def pead_q5(days: int = Query(120, ge=7, le=1200)):
    """Recent stocks at the intersection: SUE quintile 5 and EAR quintile 5."""
    from .. import pead_store
    return pead_store.q5(days)


_RPV_ALL: dict = {"stamp": None, "doc": None}


@router.get("/api/results-preview/backtest-rows")
def results_preview_backtest_rows(request: Request):
    """Every company-quarter behind Results Preview's backtest tables: the walk-forward prediction and the outcome."""
    return file_response(request, BASE_DIR / "data" / "results_preview" / "backtest_rows.json", {"pre": [], "post": []})


_RPV_REP: dict = {"stamp": None, "by_day": None}


def _reported_days() -> dict:
    """{filing day: [rows]} for the "Just reported" date picker. Two sources, the live one winning:
    reported_archive.json (every read the page showed, with the call made that evening) and, for days before
    it, the walk-forward backtest's out-of-hours results (backtest_rows.json: a call from a model fitted only
    on earlier quarters, so it never saw the result it scores)."""
    import json
    rp = BASE_DIR / "data" / "results_preview"
    files = [rp / "reported_archive.json", rp / "backtest_rows.json", rp / "latest.json", BASE_DIR / "data" / "results_read" / "latest.json"]
    stamp = tuple(f.stat().st_mtime if f.exists() else 0 for f in files)
    if _RPV_REP["stamp"] == stamp:
        return _RPV_REP["by_day"]

    def load(f, default):
        try:
            return json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return default
    from ..results_preview import post_read
    from ..movers.companies import board_map
    live = (load(files[0], {}).get("rows") or {})
    post = load(files[1], {}).get("post") or []
    bins = ((load(files[2], {}).get("backtest") or {}).get("post") or {}).get("bins") or []
    reads = (load(files[3], {}) or {}).get("reads") or {}
    bmap = board_map()
    rows = {k: v for k, v in live.items() if v.get("filed")}
    for r in post:
        k = f"NSE:{r['s']}|{r['q']}"
        if k in rows or not r.get("f") or r.get("p") is None:
            continue
        rd = post_read(r["p"], {}, bins)
        cl = reads.get(f"{r['s']}|{r['f']}")
        rows[k] = {"key": f"NSE:{r['s']}", "code": bmap.get(r["s"]), "symbol": r["s"], "name": r["n"], "board": bool(r.get("b")),
                   "sector": "", "quarter": r["q"], "half": False, "filed": r["f"], "in_hours": "09:00" <= r["f"][11:16] < "15:30",
                   "p_up": r["p"], "sales_g": r.get("g"), "last_g": None, "profit_g": r.get("pg"), "np": None, "np0": None,
                   "margin_ch": None, "verdict": rd["verdict"], "tone": rd["tone"], "action": rd["action"],
                   "exp": {k2: rd["bin"].get(k2) for k2 in ("up", "gap", "oc", "o3", "n")} if rd.get("bin") else None,
                   "claude": {k2: cl.get(k2) for k2 in ("verdict", "p_up", "summary", "positives", "negatives", "quality_flags")} if cl else None,
                   "result": {"date": r["d"], "move": r["mv"], "gap": r.get("gap")} if r.get("d") and r.get("mv") is not None else None,
                   "call": "backtest"}
    by_day: dict = {}
    for r in rows.values():
        by_day.setdefault(r["filed"][:10], []).append(r)
    for v in by_day.values():
        v.sort(key=lambda r: r["filed"], reverse=True)
    _RPV_REP.update(stamp=stamp, by_day=by_day)
    return by_day


@router.get("/api/results-preview/reported")
def results_preview_reported(date: str = Query("", max_length=10)):
    """Results Preview's "Just reported" for one earlier filing day (the date picker): every result filed that
    day with its overnight read and what happened next session. Without a date: the days on file."""
    by_day = _reported_days()
    days = [{"date": d, "n": len(v), "live": sum(1 for r in v if r.get("call") == "live")} for d, v in sorted(by_day.items())]
    if not date:
        return {"days": days}
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise HTTPException(status_code=400, detail="date as YYYY-MM-DD")
    return {"date": date, "rows": by_day.get(date, []), "days": days}


@router.get("/api/results-preview/stock")
def results_preview_stock(q: str = Query(..., min_length=1, max_length=60)):
    """Results Preview's "Check a stock": the next-result call for companies matching q (symbol or name)."""
    path = BASE_DIR / "data" / "results_preview" / "all.json"
    try:
        stamp = path.stat().st_mtime
    except OSError:
        return {"asof": None, "matches": []}
    if _RPV_ALL["stamp"] != stamp:
        import json
        _RPV_ALL["doc"], _RPV_ALL["stamp"] = json.loads(path.read_text(encoding="utf-8")), stamp
    doc, t = _RPV_ALL["doc"], q.strip().lower()
    rows = doc.get("companies", {}).values()
    exact = [r for r in rows if (r.get("symbol") or "").lower() == t]
    words = t.split()   # every word must appear in the symbol, the full name or the exchange's short name
    rest = [r for r in rows if r not in exact
            and all(w in f'{r.get("symbol") or ""} {r.get("name") or ""} {r.get("alias") or ""}'.lower() for w in words)]
    rest.sort(key=lambda r: (not r.get("board"), r.get("symbol") or ""))
    return {"asof": doc.get("asof"), "matches": (exact + rest)[:12]}


@router.get("/api/insider-trades")
def insider_trades(request: Request):
    return file_response(request, INSIDER_TRADES_FILE,
                         {"fetched_at": None, "count": 0, "board_count": 0, "trades": []})


@router.get("/api/insider-us")
def insider_us(request: Request):
    return file_response(request, INSIDER_US_FILE,
                         {"fetched_at": None, "from_date": None, "to_date": None,
                          "count": 0, "companies_checked": 0, "companies_with_cik": 0, "transactions": []})


@router.get("/api/announcements-us")
def announcements_us(request: Request):
    return file_response(request, ANNOUNCEMENTS_US_FILE,
                         {"fetched_at": None, "from_date": None, "to_date": None,
                          "count": 0, "companies_checked": 0, "companies_with_cik": 0, "announcements": []})


@router.get("/api/earnings-us")
def earnings_us(request: Request):
    return file_response(request, EARNINGS_US_FILE,
                         {"fetched_at": None, "asof": None, "companies_checked": 0,
                          "companies_with_data": 0, "companies": {}})


@router.get("/api/news-us")
def news_us(request: Request):
    return file_response(request, NEWS_US_FILE,
                         {"fetched_at": None, "count": 0, "companies_checked": 0,
                          "companies_with_news": 0, "items": []})


@router.get("/api/institutions-us")
def institutions_us(request: Request):
    return file_response(request, INSTITUTIONS_US_FILE,
                         {"fetched_at": None, "source_file": None, "companies_checked": 0,
                          "companies_matched": 0, "companies": {}})


@router.get("/api/institutions-flow-us")
def institutions_flow_us(request: Request):
    return file_response(request, INSTITUTIONS_FLOW_US_FILE, {"fetched_at": None, "companies": {}})


def _company_file(name: str, path):
    @router.get(f"/api/{name}-us")
    def endpoint(request: Request):
        return file_response(request, path, {"fetched_at": None, "companies": {}})
    endpoint.__name__ = f"{name}_us"
    return endpoint


for _name, _path in (("fundamentals", FUNDAMENTALS_US_FILE), ("analysts", ANALYSTS_US_FILE),
                     ("short", SHORT_US_FILE), ("performance", PERFORMANCE_US_FILE)):
    _company_file(_name, _path)


@router.get("/api/results-in")
def results_in(request: Request):
    return file_response(request, RESULTS_IN_FILE, {"fetched_at": None, "companies": {}})


@router.get("/api/company-profile-in")
def company_profile_in(request: Request):
    """India board company pages: business description, balance sheet, cash flow, ratios, shareholding."""
    return file_response(request, RESULTS_IN_FILE.parent / "profile.json", {"fetched_at": None, "companies": {}})


_BY_SYMBOL: dict[str, tuple[float, dict]] = {}


def _by_symbol(path, key: str) -> dict:
    """{symbol: [rows]} of one of the feeds above, re-read only when the file changes."""
    import json
    try:
        mt = path.stat().st_mtime
    except OSError:
        return {}
    hit = _BY_SYMBOL.get(str(path))
    if hit and hit[0] == mt:
        return hit[1]
    out: dict[str, list] = {}
    try:
        for r in json.loads(path.read_text(encoding="utf-8")).get(key) or []:
            if r.get("symbol"):
                out.setdefault(str(r["symbol"]).upper(), []).append(r)
    except (OSError, ValueError):
        return {}
    _BY_SYMBOL[str(path)] = (mt, out)
    return out


@router.get("/api/company-activity-in/{symbol}")
def company_activity_in(symbol: str):
    """One company's filings, bulk/block deals, insider trades and headlines, for its company page.

    The three disclosure lists come from the ~3-year archive when the server has it (`since` is then the
    first day it covers), and from the current feeds (a few months) when it does not. `news` is
    app/company_news.py: headlines that name the company, and those found when its stock moved 4%+."""
    from .. import company_news, disclosures_archive as A
    from ..movers.companies import board_map
    sym = symbol.strip().upper()
    if not re.fullmatch(r"[A-Z0-9&_.-]{1,30}", sym):
        raise HTTPException(status_code=404)
    news = company_news.for_company(board_map().get(sym), sym)
    hist = A.company(sym)
    if hist is not None:
        return {"symbol": sym, "since": hist["since"], "announcements": hist["ann"], "deals": hist["deals"],
                "insider": hist["ins"], "news": news}
    return {"symbol": sym, "since": None,
            "announcements": _by_symbol(ANNOUNCEMENTS_FILE, "announcements").get(sym, [])[:200],
            "deals": _by_symbol(DATA_FILE, "deals").get(sym, [])[:100],
            "insider": _by_symbol(INSIDER_TRADES_FILE, "trades").get(sym, [])[:100],
            "news": news}


LOGO_DIR = BASE_DIR / "data" / "logos"
LOGO_TYPES = {"png": "image/png", "ico": "image/x-icon", "svg": "image/svg+xml", "jpg": "image/jpeg", "webp": "image/webp", "gif": "image/gif"}


@router.get("/api/logos-in")
def logos_in(request: Request):
    """Which board companies have a logo on file (scripts/run_logos_in.py)."""
    return file_response(request, LOGO_DIR / "index.json", {"logos": {}, "failed": {}})


@router.get("/api/logo-in/{code}")
def logo_in(code: str):
    """One company's logo, saved from its own website by scripts/run_logos_in.py."""
    from fastapi.responses import FileResponse
    if not re.fullmatch(r"[A-Za-z0-9_&-]{1,30}", code):
        raise HTTPException(status_code=404)
    stem = re.sub(r"[^A-Za-z0-9_-]", "_", code)
    for ext, media in LOGO_TYPES.items():
        path = LOGO_DIR / f"{stem}.{ext}"
        if path.is_file():
            # an SVG is only ever shown through <img>, where its scripts can't run; the CSP makes sure of it
            return FileResponse(path, media_type=media, headers={"Cache-Control": "public, max-age=604800",
                                                                 "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox"})
    raise HTTPException(status_code=404)


SECTOR_STRENGTH_DIR = BASE_DIR / "data" / "sector_strength"


@router.get("/api/sector-strength")
def sector_strength(request: Request):
    """Sector Strength: each tracked sector's stocks with their 1/2/3/5-day returns, and the Nifty 500 (app/sector_strength.py)."""
    return file_response(request, SECTOR_STRENGTH_DIR / "latest.json", {"asof": None, "sectors": []})


@router.get("/api/sector-strength/indices")
def sector_strength_indices(request: Request):
    """Each sector's daily level (equal and market-cap weighted) beside the Nifty 500, ~3 years, for the comparison chart."""
    return file_response(request, SECTOR_STRENGTH_DIR / "indices.json", {"dates": [], "sectors": {}, "nifty500": []})


@router.get("/api/sector-strength/daily")
def sector_strength_daily(request: Request):
    """Each session's breadth per sector and the Nifty 500, about three years (the date picker)."""
    return file_response(request, SECTOR_STRENGTH_DIR / "daily.json", {"dates": [], "sectors": {}, "nifty500": []})


_DAY_CACHE: dict = {}


@router.get("/api/sector-strength/day")
def sector_strength_day(slug: str, date: str):
    """One sector's stocks on one past session: each one's move that day, from the split-adjusted chart candles
    (board companies' own charts, everyone else's from the Screen any Chart bundle). Stocks too thinly traded
    to have a chart are left out."""
    import json
    if not re.fullmatch(r"[a-z0-9-]{2,40}", slug) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise HTTPException(status_code=400, detail="bad sector or date")
    latest_path = SECTOR_STRENGTH_DIR / "latest.json"
    stamp = latest_path.stat().st_mtime if latest_path.exists() else 0
    key = (slug, date, stamp)
    if key in _DAY_CACHE:
        return _DAY_CACHE[key]
    from .. import charts, universe
    latest = json.loads(latest_path.read_text(encoding="utf-8"))
    sec = next((x for x in latest.get("sectors") or [] if x["slug"] == slug), None)
    if not sec:
        raise HTTPException(status_code=404, detail="unknown sector")
    try:
        board = json.loads((BASE_DIR / "data" / "companies_raw.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        board = []
    by_nse = {str(b.get("nse_code")): str(b["code"]) for b in board if b.get("nse_code")}
    by_bse = {str(b.get("bse_code")): str(b["code"]) for b in board if b.get("bse_code")}
    out = []
    for st in sec["stocks"]:
        if not st.get("exchange"):
            continue
        ex, sym, code = st["exchange"], st.get("symbol"), str(st.get("code"))
        series = None
        bcode = by_nse.get(sym) if ex == "NSE" else (by_bse.get(code) or by_nse.get(code))
        if bcode:
            series = charts.load_series(bcode)
        if not series:
            series = universe.load(charts.universe_key(ex, sym if ex == "NSE" else code))
        rows = (series or {}).get("rows") or []
        i = next((k for k in range(len(rows) - 1, 0, -1) if rows[k][0] == date), None)
        move = round((rows[i][4] / rows[i - 1][4] - 1) * 100, 2) if i and rows[i - 1][4] else None
        out.append({"exchange": ex, "symbol": sym, "code": code, "name": st.get("full_name") or st.get("name"),
                    "industry": st.get("industry"), "close": rows[i][4] if i else None, "move": move,
                    "prev_date": rows[i - 1][0] if i else None})
    res = {"slug": slug, "date": date, "stocks": out, "priced": sum(1 for x in out if x["move"] is not None)}
    if len(_DAY_CACHE) > 200:
        _DAY_CACHE.clear()
    _DAY_CACHE[key] = res
    return res


@router.get("/api/sector-strength/history")
def sector_strength_history(request: Request):
    """Each sector's (and the Nifty 500's) breadth over the last 60 sessions, for the sparklines."""
    return file_response(request, SECTOR_STRENGTH_DIR / "history.json", {"dates": [], "sectors": {}})


@router.get("/api/results-calendar-in")
def results_calendar_in(request: Request):
    return file_response(request, RESULTS_CALENDAR_IN_FILE, {"fetched_at": None, "asof": None, "items": [], "events": []})


@router.get("/api/transcripts-in")
def transcripts_in_index(request: Request):
    return file_response(request, TRANSCRIPTS_IN_DIR / "index.json", {"fetched_at": None, "companies": {}})


@router.get("/api/transcripts-in/{code}")
def transcripts_in(code: str, request: Request):
    """Stored gzipped; sent as is to any browser that accepts gzip (all of them)."""
    if not re.fullmatch(r"[A-Za-z0-9_&-]{1,30}", code):
        raise HTTPException(status_code=404)
    path = TRANSCRIPTS_IN_DIR / f"{re.sub(r'[^A-Za-z0-9_-]', '_', code)}.json.gz"
    try:
        st = path.stat()
    except OSError:
        raise HTTPException(status_code=404, detail="No transcripts on file for this company")
    etag = f'"{int(st.st_mtime)}-{st.st_size}"'
    headers = {"ETag": etag, "Cache-Control": "private, no-cache", "Vary": "Accept-Encoding"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    body = path.read_bytes()
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(body, media_type="application/json", headers={**headers, "Content-Encoding": "gzip"})
    import gzip
    return Response(gzip.decompress(body), media_type="application/json", headers=headers)


@router.get("/api/guidance-in")
def guidance_in(request: Request):
    return file_response(request, GUIDANCE_IN_FILE, {"fetched_at": None, "companies": {}})


@router.get("/api/ipo-us")
def ipo_us(request: Request):
    return file_response(request, IPO_US_FILE, {"fetched_at": None, "count": 0, "items": []})
