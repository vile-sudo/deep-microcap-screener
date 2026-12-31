"""
The Deals page's history query (app/disclosures_archive.py), against a small archive built here.

The real archive is a 250 MB release asset the server downloads; these tests never touch it.
"""
import pytest


def deal(date, symbol, client, side, qty, price=100.0, kind="bulk"):
    return {"date": date, "symbol": symbol, "name": symbol + " LTD", "kind": kind, "client": client, "side": side,
            "quantity": qty, "price": price, "value_cr": round(qty * price / 1e7, 4)}


def filing(seq, date, symbol, kind, weight):
    return {"seq_id": str(seq), "date": date, "filed_at": date + "T10:00:00", "symbol": symbol, "name": symbol + " LTD",
            "category": kind.title(), "kind": kind, "weight": weight, "summary": f"{symbol} {kind}", "url": "https://example.com/x.pdf"}


DEALS = [
    # a trader in and out the same day, ending flat: a round trip (both rows)
    deal("2026-12-10", "AAA", "FAST TRADING LLP", "BUY", 100_000),
    deal("2026-12-10", "AAA", "FAST TRADING LLP", "SELL", 100_000),
    # bought far more than sold: a real position, kept
    deal("2026-12-10", "AAA", "PATIENT FUND", "BUY", 500_000),
    deal("2026-12-10", "AAA", "PATIENT FUND", "SELL", 50_000),
    # one side only: kept
    deal("2026-12-11", "BBB", "FAST TRADING LLP", "BUY", 200_000),
    # same client, both sides, but on different days: not a round trip
    deal("2026-12-11", "CCC", "SWING CAPITAL", "BUY", 80_000),
    deal("2026-12-12", "CCC", "SWING CAPITAL", "SELL", 80_000),
    # just outside the window used below
    deal("2026-11-01", "AAA", "FAST TRADING LLP", "BUY", 10_000),
    deal("2026-11-01", "AAA", "FAST TRADING LLP", "SELL", 10_000),
]
FILINGS = [
    filing(1, "2026-12-10", "AAA", "order win", 4),
    filing(2, "2026-12-10", "AAA", "investor meeting", 1),
    filing(3, "2026-12-11", "BBB", "results", 5),
    filing(4, "2026-12-11", "BBB", "other disclosure", 1),
    filing(5, "2026-12-12", "CCC", "other disclosure", 2),
]


@pytest.fixture()
def archive(tmp_path, monkeypatch, no_network):
    from app import disclosures_archive as A

    path = tmp_path / "archive.sqlite"
    con = A.connect(path)
    A.upsert(con, "deals", DEALS)
    A.upsert(con, "ann", FILINGS)
    A.mark_round_trips(con)
    con.commit()
    con.close()
    monkeypatch.setattr(A, "archive_path", lambda: path)
    return A


def test_everything_is_on_file_by_default(archive):
    res = archive.query("deals", "2026-12-01", "2026-12-31")
    assert res["available"] and res["total"] == 7 and res["hidden"] == 0


def test_clean_hides_only_same_day_round_trips(archive):
    res = archive.query("deals", "2026-12-01", "2026-12-31", clean=True)
    assert res["total"] == 5 and res["hidden"] == 2
    assert all(r["client"] != "FAST TRADING LLP" or r["symbol"] == "BBB" for r in res["rows"])
    kept = {(r["client"], r["side"]) for r in res["rows"]}
    assert ("PATIENT FUND", "BUY") in kept and ("PATIENT FUND", "SELL") in kept     # net position, not a round trip
    assert ("SWING CAPITAL", "BUY") in kept and ("SWING CAPITAL", "SELL") in kept   # different days


def test_clean_works_with_the_other_filters(archive):
    res = archive.query("deals", "2026-12-01", "2026-12-31", clean=True, q="aaa", filters={"side": "BUY", "kind": ""})
    assert [r["client"] for r in res["rows"]] == ["PATIENT FUND"] and res["hidden"] == 1
    assert archive.query("deals", "2026-11-01", "2026-11-30", clean=True)["total"] == 0


def test_a_late_other_side_is_picked_up(archive, tmp_path):
    con = archive.connect(tmp_path / "archive.sqlite")
    archive.upsert(con, "deals", [deal("2026-12-11", "BBB", "FAST TRADING LLP", "SELL", 190_000)])
    assert archive.mark_round_trips(con) == 6
    con.commit()
    con.close()
    assert archive.query("deals", "2026-12-11", "2026-12-11", clean=True, q="bbb")["total"] == 0


def test_an_older_archive_gains_the_flag(archive, tmp_path):
    import sqlite3

    old = tmp_path / "old.sqlite"
    con = sqlite3.connect(old)
    con.execute("CREATE TABLE deals (k TEXT PRIMARY KEY, date TEXT, symbol TEXT, name TEXT, kind TEXT, client TEXT, "
                "side TEXT, quantity REAL, price REAL, value_cr REAL)")
    con.commit()
    con.close()
    con = archive.connect(old)
    assert "rt" in [r[1] for r in con.execute("PRAGMA table_info(deals)")]
    con.close()


def test_material_hides_low_weight_filings(archive):
    assert archive.query("ann", "2026-12-01", "2026-12-31")["total"] == 5
    res = archive.query("ann", "2026-12-01", "2026-12-31", material=True)
    assert res["total"] == 2 and res["hidden"] == 3
    assert {r["kind"] for r in res["rows"]} == {"order win", "results"}


def test_naming_a_category_always_shows_it(archive):
    res = archive.query("ann", "2026-12-01", "2026-12-31", material=True, filters={"kind": "other disclosure"})
    assert res["total"] == 2 and res["hidden"] == 0


def test_the_route_passes_the_switches(archive, client):
    r = client.get("/api/disclosures/deals", params={"from": "2026-12-01", "to": "2026-12-31", "clean": 1})
    assert r.status_code == 200 and r.json()["total"] == 5 and r.json()["hidden"] == 2
    r = client.get("/api/disclosures/ann", params={"from": "2026-12-01", "to": "2026-12-31", "material": 1})
    assert r.json()["total"] == 2
    assert client.get("/api/disclosures/deals", params={"from": "x", "to": "y"}).status_code == 400


def test_deals_sort_on_any_column_and_filter_by_size_and_client(archive):
    rng = ("deals", "2026-12-01", "2026-12-31")
    res = archive.query(*rng, sort="qty", asc=True)
    qty = [r["quantity"] for r in res["rows"]]
    assert qty == sorted(qty) and len(qty) == 7
    names = [r["client"] for r in archive.query(*rng, sort="client", asc=True)["rows"]]
    assert names == sorted(names)
    assert archive.query(*rng, minq=200_000)["total"] == 2 and archive.query(*rng, minv=5)["total"] == 1
    assert archive.query(*rng, pmin=500)["total"] == 0 and archive.query(*rng, pmax=500)["total"] == 7
    res = archive.query(*rng, who="fund")
    assert res["total"] == 2 and {r["client"] for r in res["rows"]} == {"PATIENT FUND"}
    assert all(r["who"] == "fund" for r in res["rows"])


def test_who_the_client_is():
    from app import deal_clients as C

    assert C.by_name("HDFC MUTUAL FUND") == "mf" and C.by_name("MORGAN STANLEY ASIA SINGAPORE PTE") == "fpi"
    assert C.by_name("RAMESH JAIN (HUF)") == "huf" and C.by_name("ANKITA VISHAL SHAH") == "person"
    assert C.by_name("PROGNOSIS SECURITIES PVT. LTD") == "broker" and C.by_name("YASHODA INN PVT LTD") == "company"
    assert C.by_name("S A CAPITALS") == "company" and C.by_name("") == ""
    # the company's own insider filings outrank the name, for that company only and whatever the word order
    ins = C.insider_index([{"symbol": "AAA", "person": "Yashoda Inn Private Limited", "category": "Promoter Group"},
                           {"symbol": "AAA", "person": "Shah Ankita Vishal", "category": "Director"}])
    assert C.who("AAA", "YASHODA INN PVT LTD", ins) == "promoter" and C.who("BBB", "YASHODA INN PVT LTD", ins) == "company"
    assert C.who("AAA", "ANKITA VISHAL SHAH", ins) == "insider"
    # a client that is in and out the same day in most of its deals is a same-day trader
    rows = [deal("2026-12-10", "AAA", "QUICK LLP", s, 1000) for s in ("BUY", "SELL")] * 3 + [deal("2026-12-11", "BBB", "SLOW LLP", "BUY", 1000)] * 6
    traders = C.trader_set(C.round_trip_counts(rows))
    assert C.who("AAA", "QUICK LLP", None, traders) == "trader" and C.who("BBB", "SLOW LLP", None, traders) == "company"


def test_the_deals_feed_says_who_each_client_is(client):
    deals = client.get("/api/deals").json()["deals"]
    assert deals and all("who" in d for d in deals)
    assert {"person", "company"} <= {d["who"] for d in deals}


def test_announcements_sort_on_any_column(archive):
    rng = ("ann", "2026-12-01", "2026-12-31")
    syms = [r["symbol"] for r in archive.query(*rng, sort="company", asc=True)["rows"]]
    assert syms == sorted(syms) and len(syms) == 5
    kinds = [r["kind"] for r in archive.query(*rng, sort="category", asc=True)["rows"]]
    assert kinds == sorted(kinds)
    filed = [r["filed_at"] for r in archive.query(*rng, sort="date", asc=True)["rows"]]
    assert filed == sorted(filed) and filed != sorted(filed, reverse=True)
