"""
The MCP server (app/mcp_server.py, app/routers/mcp.py): the protocol, every tool against the repo's own
data, and the account key. The suite runs with accounts off, where any key is accepted; the key check
itself is tested on the function that does it.
"""
import json

import pytest

URL = "/mcp/a-key-for-the-tests-0000"


def rpc(client, method, params=None, url=URL):
    r = client.post(url, json={"jsonrpc": "2.0", "id": 7, "method": method, "params": params or {}})
    assert r.status_code == 200, r.text[:300]
    body = r.json()
    assert body["jsonrpc"] == "2.0" and body["id"] == 7
    return body


def call(client, name, **args):
    res = rpc(client, "tools/call", {"name": name, "arguments": args})["result"]
    assert not res.get("isError"), res["content"][0]["text"]
    return json.loads(res["content"][0]["text"])


def test_handshake(client):
    res = rpc(client, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}})["result"]
    assert res["protocolVersion"] == "2025-06-18" and res["serverInfo"]["name"] == "deep-sweep" and "tools" in res["capabilities"]
    assert rpc(client, "initialize", {"protocolVersion": "1999-01-01"})["result"]["protocolVersion"] == "2025-06-18"
    # a notification has no answer; there is no stream to open; an unknown method is an error, not a crash
    assert client.post(URL, json={"jsonrpc": "2.0", "method": "notifications/initialized"}).status_code == 202
    assert client.get(URL).status_code == 405
    assert rpc(client, "ping")["result"] == {}
    assert rpc(client, "no/such")["error"]["code"] == -32601
    assert client.post(URL, content=b"{not json").status_code == 400
    batch = client.post(URL, json=[{"jsonrpc": "2.0", "id": 1, "method": "ping"}, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}]).json()
    assert [b["id"] for b in batch] == [1, 2]


def test_tools_are_listed_with_schemas(client):
    tools = rpc(client, "tools/list")["result"]["tools"]
    names = [t["name"] for t in tools]
    assert names == ["find_company", "company", "deals", "insider_trades", "promoters_buying", "announcements", "news", "list_datasets", "query"]
    for t in tools:
        assert t["description"] and t["inputSchema"]["type"] == "object" and t["annotations"]["readOnlyHint"] is True


def test_find_and_read_a_company(client):
    hit = call(client, "find_company", query="bharat electronics")
    assert hit["rows"][0]["code"] == "BEL"
    co = call(client, "company", company="bel")
    assert co["on_board"] and co["scorecard"]["name"].startswith("Bharat Electronics")
    assert co["financials"] and co["profile"] and set(co["activity"]) >= {"announcements", "deals", "insider", "news"}
    off = call(client, "company", company="NO-SUCH-CO", sections=["scorecard"])
    assert off["on_board"] is False and off["scorecard"] == "not on the board"
    assert call(client, "find_company", query="zzzz-no-such")["total"] == 0


def test_deals_tool(client):
    feed = client.get("/api/deals").json()["deals"]
    sym = feed[0]["symbol"]
    res = call(client, "deals", symbol=sym, include_round_trips=True, limit=200)
    assert res["total"] == sum(1 for d in feed if d["symbol"] == sym) and all(r["symbol"] == sym for r in res["rows"])
    assert call(client, "deals", symbol=sym)["total"] <= res["total"]            # round trips left out by default
    big = call(client, "deals", who="mf", min_value_cr=5, sort="value", limit=30)
    vals = [r["value_cr"] for r in big["rows"]]
    assert vals and vals == sorted(vals, reverse=True) and min(vals) >= 5 and {r["who"] for r in big["rows"]} == {"mf"}
    one = call(client, "deals", side="SELL", date_from=feed[0]["date"], date_to=feed[0]["date"], limit=50)
    assert one["rows"] and all(r["side"] == "SELL" and r["date"] == feed[0]["date"] for r in one["rows"])


def test_insider_and_promoter_tools(client):
    trades = client.get("/api/insider-trades").json()["trades"]
    res = call(client, "insider_trades", promoters_only=True, mode="Market Purchase", sort="value", limit=40)
    assert res["rows"] and all("promoter" in r["category"].lower() and r["mode"] == "Market Purchase" for r in res["rows"])
    vals = [r["value_cr"] for r in res["rows"]]
    assert vals == sorted(vals, reverse=True)
    prom = call(client, "promoters_buying", limit=200)
    assert prom["rows"] and all(r["buying_days"] >= 3 for r in prom["rows"])
    r = prom["rows"][0]
    mine = [t for t in trades if t["symbol"] == r["symbol"] and "promoter" in (t.get("category") or "").lower()
            and t["side"] == "BUY" and t["mode"] == "Market Purchase"]
    assert len({t["date"] for t in mine}) == r["buying_days"] and abs(sum(t["value_cr"] or 0 for t in mine) - r["value_cr"]) < 0.01
    assert call(client, "promoters_buying", min_days=6)["total"] <= prom["total"]


def test_announcements_and_news_tools(client):
    wins = call(client, "announcements", category="order win", limit=10)
    assert wins["rows"] and all(r["kind"] == "order win" and r["summary"] for r in wins["rows"])
    every = call(client, "announcements", material_only=False)["total"]
    assert every > call(client, "announcements")["total"] > 0
    news = call(client, "news", limit=5)
    assert len(news["rows"]) == 5 and all(r["title"] and r["link"] for r in news["rows"])
    stamps = [r["published"] for r in news["rows"]]
    assert stamps == sorted(stamps, reverse=True)


def test_every_dataset_reads(client):
    from app import mcp_server as M

    listed = call(client, "list_datasets")["datasets"]
    assert {d["dataset"] for d in listed} == set(M.DATASETS)
    for name, spec in M.DATASETS.items():
        res = call(client, "query", dataset=name, limit=3)
        if spec["map"] is not None:
            assert res["companies"] > 0, name
            one = call(client, "query", dataset=name, symbol=res["symbols"][0])
            assert one["found"] and one["entry"], name
        else:
            assert res["total"] > 0 and len(res["rows"]) <= 3, name
        assert len(json.dumps(res)) < M.MAX_CHARS * 2, name


def test_query_filters_sorts_and_pages(client):
    res = call(client, "query", dataset="board", where={"final_score": {"min": 80}}, sort="-market_cap_cr",
               fields=["code", "final_score", "market_cap_cr"], limit=10)
    caps = [r["market_cap_cr"] for r in res["rows"]]
    assert caps == sorted(caps, reverse=True) and all(r["final_score"] >= 80 and set(r) == {"code", "final_score", "market_cap_cr"} for r in res["rows"])
    nxt = call(client, "query", dataset="board", where={"final_score": {"min": 80}}, sort="-market_cap_cr", fields=["code"], limit=10, offset=10)
    assert nxt["offset"] == 10 and not {r["code"] for r in nxt["rows"]} & {r["code"] for r in res["rows"]}
    # long fields are left out of a row until they are asked for by name
    row = call(client, "query", dataset="board", symbol="BEL")
    assert "moat_note" in row["fields_left_out"] and "moat_note" not in row["rows"][0]
    assert call(client, "query", dataset="board", symbol="BEL", fields=["moat_note"])["rows"][0]["moat_note"]
    bad = rpc(client, "tools/call", {"name": "query", "arguments": {"dataset": "users"}})["result"]
    assert bad["isError"] and "unknown dataset" in bad["content"][0]["text"]
    assert rpc(client, "tools/call", {"name": "delete_everything", "arguments": {}})["result"]["isError"]


def test_only_named_site_routes_can_be_reached():
    from app import mcp_server as M

    paths = {spec["path"] for spec in M.DATASETS.values()}
    assert all(p.startswith("/api/") for p in paths)
    assert not any(x in p for p in paths for x in ("/me", "/admin", "/auth", "/kite", "/push", "/watchlist", "/cron"))


def test_the_key_is_the_login(app):
    from app import auth
    from app.database import SessionLocal
    from app.models import McpKey, User
    from app.routers.mcp import _key_user

    with SessionLocal() as db:
        u = User(email="mcp-test@example.com", name="M", password_hash="x", status="approved", created_at=auth.utcnow())
        db.add(u)
        db.commit()
        db.add(McpKey(token_hash=auth._digest("the-right-key-" + "k" * 30), user_id=u.id, created_at=auth.utcnow()))
        db.commit()
        uid = u.id
    assert _key_user("the-right-key-" + "k" * 30)["id"] == uid
    assert _key_user("the-wrong-key-" + "k" * 30) is None
    with SessionLocal() as db:
        db.get(User, uid).status = "disabled"
        db.commit()
    assert _key_user("the-right-key-" + "k" * 30) is None            # a disabled account's link stops working
