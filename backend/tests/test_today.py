"""
The Today feed (app/today.py): what changed on board companies, one ranked row per company.
The ranking rules are tested on small made-up feeds; the route is tested on the real data files.
"""
import json
from datetime import date, timedelta

import pytest


@pytest.fixture()
def feeds(tmp_path, monkeypatch, no_network):
    from app import today as T

    day, prev = "2026-12-17", "2026-12-16"
    soon = (date.today() + timedelta(days=1)).isoformat()

    def deal(d, sym, client, side, qty, cr):
        return {"date": d, "symbol": sym, "name": sym + " LTD", "board_code": sym, "kind": "bulk", "client": client,
                "side": side, "quantity": qty, "price": 100.0, "value_cr": cr}

    def filing(d, sym, kind, weight, summary):
        return {"date": d, "symbol": sym, "name": sym + " LTD", "board_code": sym, "category": kind, "kind": kind,
                "weight": weight, "summary": summary, "url": "https://example.com/f.pdf"}

    def trade(d, sym, side, mode, category, cr):
        return {"date": d, "symbol": sym, "name": sym + " LTD", "board_code": sym, "person": "A PROMOTER",
                "category": category, "side": side, "mode": mode, "value_cr": cr}

    def move(sym, pct, headline=None, confidence="none"):
        return {"symbol": sym, "name": sym + " LTD", "board_code": sym, "pct_change": pct, "corporate_action": None,
                "why": {"headline": headline or "No disclosed reason", "confidence": confidence, "evidence": []}}

    files = {
        "companies": [{"code": c, "name": c + " Ltd"} for c in ("AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG")],
        "deals": {"deals": [
            deal(day, "AAA", "PATIENT FUND", "BUY", 500_000, 40.0),
            deal(day, "BBB", "FAST TRADING LLP", "BUY", 100_000, 9.0),      # a same-day round trip: ignored
            deal(day, "BBB", "FAST TRADING LLP", "SELL", 100_000, 9.0),
            deal(day, "ZZZ", "SOMEONE", "BUY", 1, 500.0) | {"board_code": None},   # not a board company
        ]},
        "ann": {"announcements": [
            filing(day, "AAA", "order win", 4, "AAA Limited has informed the Exchange regarding receipt of a large order"),
            filing(day, "AAA", "order win", 4, "AAA Limited has informed the Exchange regarding receipt of a large order"),
            filing(day, "CCC", "investor meeting", 1, "Analyst meet"),       # low weight: ignored
            filing(prev, "DDD", "results", 5, "Financial results for the quarter"),
        ]},
        "insider": {"trades": [
            trade(day, "EEE", "BUY", "Market Purchase", "Promoter", 3.2),
            trade(day, "FFF", "BUY", "Gift", "Promoter", 50.0),               # a gift, not a market trade: ignored
        ]},
        "rescal": {"items": [{"code": "GGG", "name": "GGG Ltd", "date": soon, "status": "confirmed", "result": "Q3 results"}]},
        "setups": {"as_of": day, "feed": [{"code": "AAA", "kind": "breakout", "chg_pct": 6.0, "text": "broke out of its base."}]},
    }
    for key, content in files.items():
        path = tmp_path / f"{key}.json"
        path.write_text(json.dumps(content), encoding="utf-8")
        monkeypatch.setitem(T.FILES, key, path)
    movers = tmp_path / "movers"
    movers.mkdir()
    (movers / f"{day}.json").write_text(json.dumps({"trade_date": day, "moves": [
        move("AAA", 7.5, "Order win disclosed to the exchange", "high"),
        move("CCC", 45.0),                                                    # huge, unexplained: a data artefact
    ]}), encoding="utf-8")
    monkeypatch.setattr(T, "MOVERS_DIR", movers)
    monkeypatch.setattr(T, "board_map", lambda: {})
    return T


def by_code(result):
    return {c["code"]: c for c in result["companies"]}


def test_events_fold_into_one_row_per_company(feeds):
    res = feeds.build(3)
    rows = by_code(res)
    assert res["as_of"] == "2026-12-17" and res["from"] == "2026-12-15"
    assert rows["AAA"]["kinds"] == ["filing", "deal", "move", "signal"]
    assert len([e for e in rows["AAA"]["events"] if e["type"] == "filing"]) == 1     # the duplicate filing is merged
    assert rows["AAA"]["events"][0]["detail"] == "Receipt of a large order"          # boilerplate trimmed


def test_the_company_with_most_going_on_comes_first(feeds):
    res = feeds.build(3)
    assert res["companies"][0]["code"] == "AAA"
    ranks = [c["rank"] for c in res["companies"]]
    assert ranks == sorted(ranks, reverse=True)


def test_noise_is_left_out(feeds):
    rows = by_code(feeds.build(3))
    assert "BBB" not in rows          # only a round-trip deal
    assert "CCC" not in rows          # a routine filing and an unexplained 45% "move"
    assert "FFF" not in rows          # a gift between insiders
    assert "ZZZ" not in rows          # not on the board


def test_insiders_and_results(feeds):
    rows = by_code(feeds.build(3))
    assert rows["EEE"]["events"][0]["title"].startswith("Promoter bought") and rows["EEE"]["events"][0]["tone"] == "up"
    assert rows["GGG"]["kinds"] == ["results"]


def test_the_window(feeds):
    one = by_code(feeds.build(1))
    assert "DDD" not in one and "AAA" in one         # yesterday's results filing is outside a one-day window
    assert "DDD" in by_code(feeds.build(3))


def test_older_events_count_for_less(feeds):
    rows = by_code(feeds.build(3))
    assert rows["DDD"]["events"][0]["weight"] == pytest.approx(5 * 0.7)


def test_no_feeds_at_all(tmp_path, monkeypatch, no_network):
    from app import today as T
    for key in T.FILES:
        monkeypatch.setitem(T.FILES, key, tmp_path / "missing.json")
    monkeypatch.setattr(T, "MOVERS_DIR", tmp_path / "none")
    assert T.build(3) == {"as_of": None, "from": None, "days": 3, "count": 0, "companies": []}


def test_route_on_the_real_data(client):
    r = client.get("/api/today")
    assert r.status_code == 200
    doc = r.json()
    assert doc["days"] == 3 and doc["count"] == len(doc["companies"]) > 0
    codes = {c["code"] for c in client.get("/api/companies").json()}
    for c in doc["companies"]:
        assert c["events"] and {"type", "date", "title", "detail", "tone", "url", "weight"} <= set(c["events"][0])
    assert sum(1 for c in doc["companies"] if c["code"] in codes) > 0.9 * doc["count"]
    assert client.get("/api/today", params={"days": 0}).status_code == 422
    assert client.get("/api/today", params={"days": 99}).status_code == 422


def test_insider_repeat_filings_are_dropped():
    """scripts/run_insider_trades.py keeps one row per trade when a company files the same disclosure twice."""
    import sys
    from conftest import BACKEND
    sys.path.insert(0, str(BACKEND / "scripts"))
    import run_insider_trades as R
    base = {"date": "2026-12-28", "symbol": "TRUALT", "person": "Nirani Holdings Private Limited", "transaction_type": "Buy",
            "quantity": 35000.0, "value_cr": 1.17}
    rows = [{**base, "app_id": "5725", "broadcast_at": "29-Dec-2026 22:50:27"},
            {**base, "app_id": "5726", "broadcast_at": "29-Dec-2026 22:59:27", "person": "Nirani  Holdings Private Limited"},
            {**base, "app_id": "5700", "broadcast_at": "28-Dec-2026 10:00:00", "quantity": 20000.0},     # a different trade
            {**base, "app_id": "5701", "broadcast_at": "28-Dec-2026 10:00:00", "transaction_type": "Sell"}]
    kept, dropped = R.dedupe(rows)
    assert sorted(r["app_id"] for r in kept) == ["5700", "5701", "5726"]          # the later filing of the pair stays
    assert dropped == {"5725": "2026-12-28"}
    # the same size twice in a day, each from a different holding, is two trades
    two = [{**base, "app_id": "1", "pre_qty": 279332.0, "post_qty": 264332.0}, {**base, "app_id": "2", "pre_qty": 264332.0, "post_qty": 249332.0}]
    assert len(R.dedupe(two)[0]) == 2


def test_insider_trades_get_the_days_delivery():
    """Market trades are set against NSE's traded and delivered quantity for the day; nothing else is."""
    import sys
    from conftest import BACKEND
    sys.path.insert(0, str(BACKEND / "scripts"))
    import run_insider_trades as R
    rows = [{"date": "2026-12-28", "symbol": "TIERAMET", "mode": "Market Purchase", "quantity": 30000.0},
            {"date": "2026-12-28", "symbol": "NOTONNSE", "mode": "Market Sale", "quantity": 10.0},
            {"date": "2026-12-28", "symbol": "TIERAMET", "mode": "Preferential Offer", "quantity": 5.0},
            {"date": "2026-12-20", "symbol": "TIERAMET", "mode": "Market Purchase", "quantity": 7.0},      # a Sunday: no file
            {"date": "2026-12-29", "symbol": "TIERAMET", "mode": "Market Purchase", "quantity": 9.0},      # file not out yet
            {"date": "2026-12-24", "symbol": "TIERAMET", "mode": "Market Purchase", "quantity": 1.0, "dlv": [5, 4]}]
    asked, no_file = [], []
    books = {"2026-12-28": {"TIERAMET": [445333.0, 220340.0]}}
    filled = R.add_delivery(rows, no_file, "2026-12-30", lambda day: asked.append(day) or books.get(day))
    assert asked == ["2026-12-29", "2026-12-28", "2026-12-20"] and filled == 2
    assert rows[0]["dlv"] == [445333, 220340] and rows[1]["dlv"] is None
    assert "dlv" not in rows[2] and "dlv" not in rows[3] and "dlv" not in rows[4] and rows[5]["dlv"] == [5, 4]
    assert no_file == ["2026-12-20"]                      # old enough to give up on; the 29th is tried again tomorrow
    asked.clear()
    R.add_delivery(rows, no_file, "2026-12-30", lambda day: asked.append(day) or None)
    assert asked == ["2026-12-29"]

    class Reply:
        status_code = 200
        text = ("SYMBOL, SERIES, DATE1, TTL_TRD_QNTY, DELIV_QTY, DELIV_PER\n"
                "TIERAMET, EQ, 28-Dec-2026, 445333, 220340, 49.48\n"
                "NEWLIST, BE, 28-Dec-2026, 4423, -, -\n"          # trade-for-trade: every trade is a delivery
                "SOMEBOND, N1, 28-Dec-2026, 10, 10, 100\n")
    class Session:
        def get(self, url, **kw):
            assert url.endswith("sec_bhavdata_full_28122026.csv")
            return Reply()
    assert R.delivery_book(Session(), "2026-12-28") == {"TIERAMET": [445333.0, 220340.0], "NEWLIST": [4423.0, 4423.0]}
