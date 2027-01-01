"""Order book and order flow (app/orderflow.py): reading Zerodha's feed, giving each trade a side, the files
kept per day and the owner-only routes. No test talks to Zerodha: ticks are built by hand."""
import struct
from datetime import datetime

import pytest

from app import kite, orderflow


def frame(token, ltp, vol, bid, ask, tbq=500, tsq=700, ltq=10):
    """One full-mode packet as Kite sends it (prices in paise), wrapped in a one-packet frame."""
    head = struct.pack(">16I", token, round(ltp * 100), ltq, round(ltp * 100), vol, tbq, tsq,
                       10000, 10500, 9900, 10100, 0, 0, 0, 0, 1700000000)
    depth = b"".join(struct.pack(">IIH2x", 50 + i, round((bid - i * 0.05) * 100), 1 + i) for i in range(5))
    depth += b"".join(struct.pack(">IIH2x", 60 + i, round((ask + i * 0.05) * 100), 2 + i) for i in range(5))
    packet = head + depth
    assert len(packet) == 184
    return struct.pack(">H", 1) + struct.pack(">H", len(packet)) + packet


def at(hhmm):
    h, m = map(int, hhmm.split(":"))
    return datetime(2026, 12, 31, h, m, 5, tzinfo=kite.IST)


def test_parse_reads_quote_and_both_sides_of_the_book():
    (t,) = orderflow.parse(frame(408065, 128.65, 451016, 128.55, 128.71))
    assert t["token"] == 408065 and t["ltp"] == 128.65 and t["vol"] == 451016 and t["close"] == 101.0
    assert t["bids"][0] == [128.55, 50, 1] and t["bids"][4] == [128.35, 54, 5]
    assert t["asks"][0] == [128.71, 60, 2] and len(t["asks"]) == 5
    assert (t["tbq"], t["tsq"], t["ltq"]) == (500, 700, 10)


def test_parse_ignores_heartbeats_text_and_short_packets():
    assert orderflow.parse(b"\x00") == [] and orderflow.parse("{}") == [] and orderflow.parse(b"") == []
    short = struct.pack(">H", 1) + struct.pack(">H", 8) + struct.pack(">II", 1, 100)   # an ltp-mode packet
    assert orderflow.parse(short) == []


def tick(ltp, vol, bid, ask):
    return orderflow.parse(frame(1, ltp, vol, bid, ask))[0]


def test_trades_are_split_into_bought_at_ask_and_sold_at_bid():
    b = orderflow.Book("X", "X", "NSE", "2026-12-31")
    b.apply(tick(100.00, 1000, 99.95, 100.05), at("09:16"))     # the first reading only sets the baseline
    assert b.bars == {}
    b.apply(tick(100.05, 1300, 100.00, 100.10), at("09:16"))    # traded at the earlier ask: a buy
    b.apply(tick(100.00, 1350, 99.95, 100.05), at("09:17"))     # at the earlier bid: a sell
    b.apply(tick(100.00, 1370, 99.95, 100.05), at("09:18"))     # inside the spread, price unchanged: same side as before
    b.apply(tick(100.02, 1400, 99.95, 100.05), at("09:19"))     # inside the spread, price up: a buy
    b.apply(tick(100.20, 1500, 100.15, 100.25), at("09:21"))    # the next 5-minute bar
    first = b.bars["09:15"]
    assert first["lv"] == {"100.05": [0, 300], "100.00": [70, 0], "100.02": [0, 30]}
    assert (first["buy"], first["sell"], first["v"]) == (330, 70, 400)
    assert (first["o"], first["h"], first["l"], first["c"]) == (100.05, 100.05, 100.0, 100.02)
    assert b.bars["09:20"]["buy"] == 100
    s = b.summary()
    assert (s["buy"], s["sell"], s["delta"], s["recorded"], s["volume"]) == (430, 70, 360, 500, 1500)


def test_depth_is_kept_once_per_five_minutes_and_at_the_close():
    b = orderflow.Book("X", "X", "NSE", "2026-12-31")
    for hhmm in ("09:08", "09:16", "09:17", "09:21", "15:29", "15:30", "15:33"):
        b.apply(tick(100.0, 1000, 99.95, 100.05), at(hhmm))
    assert [d["t"] for d in b.depth] == ["09:15", "09:20", "15:25", "15:30"]     # nothing before the open
    b.apply(tick(101.0, 1200, 100.95, 101.05), at("15:34"))
    assert b.depth[-1]["t"] == "15:30" and b.depth[-1]["ltp"] == 101.0            # the last book wins
    assert b.bars["15:25"]["v"] == 200                                            # closing prints join the last bar


def test_a_day_is_saved_reloaded_and_carried_on(tmp_path, monkeypatch):
    monkeypatch.setattr(orderflow, "DIR", tmp_path)
    b = orderflow.Book("ABC", "ABC", "NSE", "2026-12-31")
    b.apply(tick(100.00, 1000, 99.95, 100.05), at("09:16"))
    b.apply(tick(100.05, 1300, 100.00, 100.10), at("09:16"))
    orderflow.save(b)
    again = orderflow.Book("ABC", "ABC", "NSE", "2026-12-31", orderflow.load("ABC", "2026-12-31"))
    again.apply(tick(100.05, 1400, 100.00, 100.10), at("09:30"))                  # a restart: a new baseline
    again.apply(tick(100.00, 1450, 100.00, 100.10), at("09:31"))
    orderflow.save(again)
    day = orderflow.load("ABC", "2026-12-31")
    assert sorted(day["bars"]) == ["09:15", "09:30"] and day["summary"]["recorded"] == 350
    assert orderflow.days() == ["2026-12-31"] and orderflow.days("ABC") == ["2026-12-31"] and orderflow.days("NOPE") == []
    assert orderflow.history("ABC")[0]["delta"] == 250
    stale = orderflow.Book("ABC", "ABC", "NSE", "2027-01-01", day)                # yesterday's file is not today's start
    assert stale.bars == {}


def test_recorder_stays_off_without_zerodha():
    assert orderflow.should_run(at("10:00")) is False and orderflow.tick() is False


def test_routes(client, tmp_path, monkeypatch):
    monkeypatch.setattr(orderflow, "DIR", tmp_path)
    s = client.get("/api/orderflow/status").json()
    assert s["allowed"] is True and s["connected"] is False and s["recording"] is False
    code = client.get("/api/companies").json()[0]["code"]
    assert client.get("/api/orderflow/depth", params={"code": code}).json()["status"] in ("offline", "unknown")
    assert client.get("/api/orderflow/day", params={"code": code}).json() == {"days": [], "history": [], "day": None, "recording": False}
    b = orderflow.Book(code, code, "NSE", "2026-12-31")
    b.apply(tick(100.00, 1000, 99.95, 100.05), at("09:16"))
    b.apply(tick(100.05, 1300, 100.00, 100.10), at("09:16"))
    orderflow.save(b)
    d = client.get("/api/orderflow/day", params={"code": code}).json()
    assert d["days"] == ["2026-12-31"] and d["day"]["bars"]["09:15"]["buy"] == 300 and d["history"][0]["buy"] == 300
    assert client.get("/api/orderflow/day", params={"code": code, "date": "nope"}).status_code == 400


def test_other_people_never_see_it(client, monkeypatch):
    from types import SimpleNamespace
    from app import auth
    from app.routers import orderflow as routes

    def req(user):
        return SimpleNamespace(state=SimpleNamespace(user=user), cookies={})
    assert routes.allowed(req(None)) is True                          # no accounts at all: open, as in development
    monkeypatch.setattr(auth, "accounts_enabled", lambda: True)
    monkeypatch.setattr(auth, "user_for_token", lambda token: None)
    assert routes.allowed(req({"id": 1, "is_admin": True})) is True
    assert routes.allowed(req({"id": 2, "is_admin": False})) is False and routes.allowed(req(None)) is False
    monkeypatch.setattr(auth, "accounts_enabled", lambda: False)      # the site gate open, this one shut: a member
    monkeypatch.setattr(routes, "allowed", lambda request: False)
    assert client.get("/api/orderflow/status").json() == {"allowed": False}
    assert client.get("/api/orderflow/depth", params={"code": "X"}).status_code == 403
    assert client.get("/api/orderflow/day", params={"code": "X"}).status_code == 403
