"""
Every read-only route must answer, and the feeds the pages are built on must
keep the fields the frontend reads.

A new GET route is picked up automatically by test_get_route_answers. If it has
a path or required query parameter, add an example to SAMPLE_PATHS / QUERIES.
"""
import pytest

# Routes that legitimately refuse an anonymous, unconfigured test client.
EXPECTED_STATUS = {
    "/api/admin/users": 403, "/api/admin/feedback": 403, "/api/companies/hidden": 403,
    "/api/me/settings": 401, "/api/me/filters": 401, "/api/me/updates": 401, "/api/me/mcp": 401,
    "/api/kite/login": 503,       # Zerodha keys are blank in tests
    "/api/kite/callback": 400,    # no request token
}
# Required query parameters, with a value that exists in the data.
QUERIES = {
    "/api/pead/calc": {"q": "RELIANCE"},
    "/api/results-preview/stock": {"q": "RELIANCE"},
}
NOT_JSON = {"/api/companies/export.csv", "/api/kite/callback"}


def _get_routes(app, with_params):
    out = []
    for r in app.routes:
        if "GET" in (getattr(r, "methods", None) or ()) and ("{" in r.path) == with_params:
            out.append(r.path)
    return sorted(out)


def pytest_generate_tests(metafunc):
    if "plain_route" in metafunc.fixturenames:
        from conftest import BACKEND  # noqa: F401  (conftest sets the test environment on import)
        from app.main import app
        metafunc.parametrize("plain_route", _get_routes(app, with_params=False))


def test_get_route_answers(client, plain_route):
    r = client.get(plain_route, params=QUERIES.get(plain_route), follow_redirects=False)
    if plain_route == "/api/sector-strength/day":
        assert r.status_code == 422   # needs a sector and a date; covered in test_sector_day
        return
    want = EXPECTED_STATUS.get(plain_route)
    if want:
        assert r.status_code == want, r.text[:300]
        return
    assert r.status_code in (200, 404) if plain_route in QUERIES else r.status_code == 200, \
        f"{plain_route} -> {r.status_code}: {r.text[:300]}"
    if plain_route.startswith("/api/") and plain_route not in NOT_JSON and r.status_code == 200:
        r.json()   # must be valid JSON


# --- routes with a path parameter: one real example each ---------------------

def test_company_page(client):
    code = client.get("/api/companies").json()[0]["code"]
    r = client.get(f"/api/companies/{code}")
    assert r.status_code == 200 and r.json()["code"] == code
    assert client.get("/api/companies/NO-SUCH-CODE").status_code == 404


def test_chart_for_a_company(client):
    companies = client.get("/api/charts").json()["companies"]
    code = companies[0]["code"] if isinstance(companies, list) else next(iter(companies))
    assert client.get(f"/api/charts/{code}").status_code == 200


def test_chart_for_any_stock(client):
    key = next(iter(client.get("/api/charts/universe").json()["stocks"]))
    assert client.get(f"/api/charts/u/{key}").status_code in (200, 404)   # 404: chart file not built for it


def test_movers_by_date(client):
    dates = client.get("/api/movers").json()["dates"]
    assert dates
    r = client.get(f"/api/movers/{dates[-1]}")
    assert r.status_code == 200 and "moves" in r.json()
    assert client.get("/api/movers/1999-01-01").status_code == 404


def test_report_pages(client):
    reports = client.get("/api/reports").json()
    code = next(iter(reports))
    assert client.get(f"/api/reports/{code}").status_code == 200


def test_ipo_report(client):
    reports = client.get("/api/ipo-reports").json()["reports"]
    if reports:
        assert client.get(f"/api/ipo-reports/{reports[0]['symbol']}").status_code == 200


def test_sector_research(client):
    sectors = client.get("/api/sectors").json()["sectors"]
    assert sectors
    assert client.get(f"/api/sectors/{sectors[0]['slug']}").status_code == 200


def test_sector_day(client):
    doc = client.get("/api/sector-strength").json()
    slug = doc["sectors"][0]["slug"]
    r = client.get("/api/sector-strength/day", params={"slug": slug, "date": doc["asof"]})
    assert r.status_code in (200, 404), r.text[:300]


def test_news_archive_day(client):
    days = client.get("/api/news-channel/dates").json()["days"]
    if days:
        day = days[0]["date"] if isinstance(days[0], dict) else days[0]
        assert client.get(f"/api/news-channel/archive/{day}").status_code == 200


def test_company_activity(client):
    sym = client.get("/api/deals").json()["deals"][0]["symbol"]
    assert client.get(f"/api/company-activity-in/{sym}").status_code == 200


def test_unknown_things_are_404_not_500(client):
    for path in ("/api/charts/NO-SUCH", "/api/reports/NO-SUCH", "/api/ipo-reports/NO-SUCH",
                 "/api/sectors/no-such", "/api/transcripts-in/NO-SUCH", "/api/disclosures/no-such",
                 "/api/logo-in/NO-SUCH", "/api/news-channel/archive/1999-01-01"):
        assert client.get(path).status_code < 500, path


# --- the fields each page reads ---------------------------------------------

def _has(rows, fields, where):
    assert rows, f"{where}: no rows"
    for row in rows[:200]:
        missing = [f for f in fields if f not in row]
        assert not missing, f"{where}: a row is missing {missing}"


def test_companies_feed(client):
    rows = client.get("/api/companies").json()
    assert len(rows) > 300
    _has(rows, ["code", "name", "sector", "final_score", "screen"], "/api/companies")
    assert len({r["code"] for r in rows}) == len(rows), "duplicate company codes"


def test_deals_feed(client):
    doc = client.get("/api/deals").json()
    _has(doc["deals"], ["date", "symbol", "name", "kind", "client", "side", "quantity", "price", "value_cr"], "/api/deals")
    assert {d["side"] for d in doc["deals"]} <= {"BUY", "SELL"}


def test_announcements_feed(client):
    doc = client.get("/api/announcements").json()
    _has(doc["announcements"], ["date", "symbol", "name", "category", "kind", "weight", "summary"], "/api/announcements")


def test_movers_feed(client):
    snap = client.get("/api/movers").json()["snapshot"]
    _has(snap["moves"], ["symbol", "name", "direction", "pct_change", "close", "why"], "/api/movers")


def test_marginpulse_feed(client):
    doc = client.get("/api/marginpulse").json()
    assert doc["mtf_date"] and len(doc["rows"]) > 500
    for key in ("sym", "name", "qty", "amt_cr", "chg3", "px3", "sit", "caution", "size_ok", "last", "breakout", "surge"):
        assert key in doc["columns"], f"/api/marginpulse: column '{key}' is gone"
    assert doc["report"]["columns"] == ["sym", "name", "qty", "amt_lakh", "on_master"]


def test_news_feed(client):
    doc = client.get("/api/news-channel").json()
    _has(doc["items"], ["country", "title", "link", "source", "published", "price_move"], "/api/news-channel")


def test_chart_universe_feed(client):
    stocks = client.get("/api/charts/universe").json()["stocks"]
    assert len(stocks) > 1000
    sample = list(stocks.values())[:200]
    _has(sample, ["name"], "/api/charts/universe")


def test_meta(client):
    meta = client.get("/api/meta").json()
    assert meta["company_count"] > 300
    stats = client.get("/api/meta/stats").json()
    assert stats["total"] == meta["company_count"]


# --- the gate ---------------------------------------------------------------

def test_writes_need_an_account(client):
    """With no admin configured the site is open to read, but nothing may be changed anonymously."""
    assert client.post("/api/admin/logic-gates/run-now").status_code in (401, 403)
    assert client.post("/api/admin/movers/run-now").status_code in (401, 403)
    assert client.post("/api/feedback", json={"message": "hello there"}).status_code in (401, 403)
    assert client.post("/api/cron/news-channel").status_code in (401, 403, 503)


def test_pages_are_served(client):
    for path in ("/", "/us", "/login", "/privacy"):
        r = client.get(path)
        assert r.status_code == 200 and "<html" in r.text.lower(), path
        assert r.headers.get("cache-control") == "no-cache", path
