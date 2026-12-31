"""
The MCP endpoint and the account's key for it (the server itself is app/mcp_server.py).

POST   /mcp/{key}        MCP over Streamable HTTP: one JSON-RPC message (or a batch) in, JSON out
GET    /api/me/mcp       {connected, created_at, last_used}
POST   /api/me/mcp       make a new key (the old one stops working) -> {url}   shown once
DELETE /api/me/mcp       switch the connection off

The key is the whole of the login: anyone holding the link reads what the account can read on the site
(nothing can be changed through it). Only its SHA-256 is stored, so the link cannot be shown again; making
a new one replaces it. With accounts switched off (local development) any key is accepted.
"""
from __future__ import annotations

import json
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .. import auth, mcp_server
from ..database import SessionLocal, get_db
from ..models import McpKey, User
from .account import _user

router = APIRouter(tags=["mcp"])


def _key_user(key: str) -> dict | None:
    with SessionLocal() as db:
        row = db.get(McpKey, auth._digest(key))
        if row is None:
            return None
        user = db.get(User, row.user_id)
        if user is None or user.status != "approved":
            return None
        now = auth.utcnow()
        if row.last_used is None or (now - row.last_used).total_seconds() > 300:
            row.last_used = now
            db.commit()
        return auth.public_user(user)


@router.post("/mcp/{key}")
async def mcp(key: str, request: Request):
    if auth.accounts_enabled():
        user = _key_user(key) if 20 <= len(key) <= 100 else None
        if user is None:
            if auth.rate_limited(f"mcp:{auth.client_ip(request)}", 30, 300):
                raise HTTPException(status_code=429, detail="Too many attempts")
            raise HTTPException(status_code=401, detail="Unknown MCP key")
    else:
        user = None
    try:
        body = json.loads(await request.body())
    except ValueError:
        return Response(json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}),
                        status_code=400, media_type="application/json")
    msgs = body if isinstance(body, list) else [body]
    answers = [a for a in [await mcp_server.handle(request.app, user, m) for m in msgs[:20]] if a is not None]
    if not answers:
        return Response(status_code=202)
    out = answers if isinstance(body, list) else answers[0]
    return Response(json.dumps(out, ensure_ascii=False, separators=(",", ":")), media_type="application/json")


@router.get("/mcp/{key}")
@router.delete("/mcp/{key}")
def mcp_no_stream(key: str):
    """No server-to-client stream and no sessions: the spec's answer for both is 405."""
    return Response(status_code=405, headers={"Allow": "POST"})


@router.get("/api/me/mcp")
def mcp_status(request: Request, db: Session = Depends(get_db)):
    row = db.query(McpKey).filter(McpKey.user_id == _user(request)["id"]).first()
    iso = lambda d: d.isoformat() + "Z" if d else None
    return {"connected": row is not None, "created_at": iso(row.created_at) if row else None,
            "last_used": iso(row.last_used) if row else None}


@router.post("/api/me/mcp")
def mcp_new_key(request: Request, db: Session = Depends(get_db)):
    me = _user(request)
    if auth.rate_limited(f"mcpkey:{me['id']}", 10, 3600):
        raise HTTPException(status_code=429, detail="Too many new links. Try again in an hour.")
    key = secrets.token_urlsafe(32)
    db.execute(delete(McpKey).where(McpKey.user_id == me["id"]))
    db.add(McpKey(token_hash=auth._digest(key), user_id=me["id"], created_at=auth.utcnow()))
    db.commit()
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    scheme = request.headers.get("x-forwarded-proto") or request.url.scheme
    if not host.startswith(("127.0.0.1", "localhost")):
        scheme = "https"
    return {"url": f"{scheme}://{host}/mcp/{key}"}


@router.delete("/api/me/mcp")
def mcp_remove_key(request: Request, db: Session = Depends(get_db)):
    db.execute(delete(McpKey).where(McpKey.user_id == _user(request)["id"]))
    db.commit()
    return {"connected": False}
