"""
Checks on the data files the scheduled jobs save.

A job that half-fails usually still writes a file: empty, cut short, or with a
field renamed. These checks catch that before a page shows it. They need only
pytest (no app import), so the Data freshness workflow runs them twice a day:

    python -m pytest backend/tests/test_data.py
"""
import json
import re
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
DATA = BACKEND / "data"
ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def load(rel):
    path = BACKEND / rel
    assert path.exists(), f"{rel} is missing"
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def check_rows(rows, where, required, min_rows, dates=("date",), numbers=()):
    """`required` fields must be present and not blank in every row; `numbers` must be numeric when set."""
    assert isinstance(rows, list), f"{where}: expected a list"
    assert len(rows) >= min_rows, f"{where}: only {len(rows)} rows (expected at least {min_rows})"
    for i, row in enumerate(rows):
        for f in required:
            assert row.get(f) not in (None, ""), f"{where} row {i}: '{f}' is empty ({row.get('symbol') or row.get('code')})"
        for f in dates:
            assert ISO_DATE.match(str(row.get(f, ""))), f"{where} row {i}: bad {f} {row.get(f)!r}"
        for f in numbers:
            v = row.get(f)
            assert v is None or (isinstance(v, (int, float)) and not isinstance(v, bool)), \
                f"{where} row {i}: '{f}' is not a number ({v!r})"


def test_companies():
    rows = load("data/companies_raw.json")
    check_rows(rows, "companies_raw.json", ["code", "name", "sector"], 300, dates=(),
               numbers=["score", "market_cap_cr", "promoter_pct", "roce_pct", "roe_pct", "pe"])
    codes = [r["code"] for r in rows]
    dup = sorted({c for c in codes if codes.count(c) > 1})
    assert not dup, f"duplicate company codes: {dup}"
    for r in rows:
        if r.get("score") is not None:
            # penalties can push a debunked claim a little below zero
            assert -50 <= r["score"] <= 100, f"{r['code']}: score {r['score']} out of range"


def test_us_companies():
    rows = load("data/companies_us_raw.json")
    check_rows(rows, "companies_us_raw.json", ["code", "name"], 100, dates=())


def test_deals():
    doc = load("data/deals/latest.json")
    check_rows(doc["deals"], "deals", ["symbol", "name", "client", "side", "kind"], 500,
               numbers=["quantity", "price", "value_cr"])
    assert {d["side"] for d in doc["deals"]} <= {"BUY", "SELL"}
    assert {d["kind"] for d in doc["deals"]} <= {"bulk", "block"}
    assert doc["count"] == len(doc["deals"])
    assert doc["from_date"] <= doc["to_date"]


def test_announcements():
    doc = load("data/announcements/latest.json")
    check_rows(doc["announcements"], "announcements", ["symbol", "name", "category", "kind"], 1000, numbers=["weight"])
    assert doc["count"] == len(doc["announcements"])


def test_insider_trades():
    doc = load("data/insider_trades/latest.json")
    check_rows(doc["trades"], "insider trades", ["symbol", "name", "person", "side"], 100,
               numbers=["quantity", "value_cr"])
    # one row per trade: a disclosure the company filed twice is kept once
    keys = [(r["date"], r["symbol"], " ".join(r["person"].split()).lower(), r.get("transaction_type"), int(r["quantity"] or 0), r.get("pre_qty"), r.get("post_qty")) for r in doc["trades"]]
    repeats = sorted({k for k in keys if keys.count(k) > 1})
    assert not repeats, f"insider trades listed more than once: {repeats[:5]}"
    assert doc["count"] == len(doc["trades"])
    # the day's NSE traded and delivered quantity, on market trades only
    with_dlv = [r for r in doc["trades"] if r.get("dlv")]
    assert len(with_dlv) > 500, f"only {len(with_dlv)} insider trades carry the day's delivery"
    for r in with_dlv:
        assert r["mode"] in ("Market Purchase", "Market Sale") and len(r["dlv"]) == 2 and 0 < r["dlv"][1] <= r["dlv"][0], r


def test_news():
    doc = load("data/news_channel/latest.json")
    check_rows(doc["items"], "news", ["country", "title", "link", "source", "published"], 100, dates=())
    for it in doc["items"]:
        assert it["link"].startswith("http"), f"news link is not a URL: {it['link'][:80]}"


def test_movers():
    files = sorted((DATA / "movers").glob("20??-??-??.json"))
    assert len(files) >= 5, "movers: fewer than 5 daily files"
    for path in files[-5:]:
        doc = json.loads(path.read_text(encoding="utf-8"))
        assert doc["trade_date"] == path.stem, f"{path.name}: trade_date is {doc['trade_date']}"
        check_rows(doc["moves"], f"movers/{path.name}", ["symbol", "name", "direction"], 1, dates=(),
                   numbers=["pct_change", "close", "prev_close"])
        assert {m["direction"] for m in doc["moves"]} <= {"UP", "DOWN"}


def test_sector_strength():
    doc = load("data/sector_strength/latest.json")
    assert ISO_DATE.match(doc["asof"])
    assert len(doc["sectors"]) >= 15, f"only {len(doc['sectors'])} sectors"
    for s in doc["sectors"]:
        assert s.get("slug") and s.get("name"), f"sector without slug/name: {str(s)[:80]}"


def test_marginpulse():
    doc = load("data/marginpulse/latest.json")
    assert ISO_DATE.match(doc["mtf_date"]) and ISO_DATE.match(doc["price_date"])
    assert doc["mtf_date"] <= doc["price_date"]
    cols = doc["columns"]
    for key in ("sym", "name", "issued", "qty", "amt_cr", "chg3", "chg5", "chg21", "pi0", "sit", "last"):
        assert key in cols, f"marginpulse: column '{key}' is gone"
    assert len(doc["rows"]) >= 500, f"marginpulse: only {len(doc['rows'])} stocks"
    assert all(len(r) == len(cols) for r in doc["rows"]), "marginpulse: a row does not match the columns"
    syms = [r[cols.index("sym")] for r in doc["rows"]]
    assert len(set(syms)) == len(syms), "marginpulse: a symbol is listed twice"
    filled = lambda key: sum(r[cols.index(key)] is not None for r in doc["rows"]) / len(doc["rows"])  # noqa: E731
    for key in ("issued", "qty", "amt_cr", "chg3", "chg5", "pi0", "last"):
        assert filled(key) > 0.8, f"marginpulse: '{key}' is blank for {1 - filled(key):.0%} of stocks"
    assert len(doc["report"]["rows"]) >= 1500, "marginpulse: NSE's MTF report is cut short"
    assert doc["summary"]["closing_cr"] > 0


def test_results_preview():
    doc = load("data/results_preview/latest.json")
    assert ISO_DATE.match(doc["asof"])
    assert doc["generated_at"]
    assert isinstance(doc["upcoming"], list) and isinstance(doc["recent"], list)
    assert len(doc["recent"]) > 100, "results preview: history is nearly empty"


def test_chart_universe():
    doc = load("chart_data/market_all.json")
    assert ISO_DATE.match(doc["as_of"])
    assert len(doc["stocks"]) > 1000, f"only {len(doc['stocks'])} stocks scanned in"


def test_alerts():
    doc = load("chart_data/alerts.json")
    assert ISO_DATE.match(doc["latest"])
    assert doc["sessions"] and doc["sessions"][-1]["date"] == doc["latest"]


@pytest.mark.parametrize("rel", sorted(
    str(p.relative_to(BACKEND)).replace("\\", "/")
    for p in DATA.glob("*/latest.json")
))
def test_every_latest_file_parses(rel):
    """Every feed's latest.json must be whole, valid JSON and not an empty shell."""
    doc = load(rel)
    assert doc, f"{rel} is empty"
