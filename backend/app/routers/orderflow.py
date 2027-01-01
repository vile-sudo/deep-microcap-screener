"""
Order book and order flow (app/orderflow.py) -- the account owner's own Zerodha feed.

Broker market data is licensed to the account holder, not for showing to other people, so with accounts
switched on every route here answers the admin only; everybody else gets {"allowed": false} and the page
shows no tab. With no accounts at all (local development) the gate is open, as everywhere else.

GET /api/orderflow/status          may I see it, is Zerodha connected, what is being recorded
GET /api/orderflow/depth?code=     the order book right now (any board company)
GET /api/orderflow/day?code=&date= one recorded day (the latest when no date), and the day-by-day record
"""
from __future__ import annotations

import re

import requests
from fastapi import APIRouter, HTTPException, Query, Request

from .. import auth, kite, orderflow

router = APIRouter(tags=["orderflow"])


def allowed(request: Request) -> bool:
    if not auth.accounts_enabled():
        return True
    user = getattr(request.state, "user", None) or auth.user_for_token(request.cookies.get(auth.COOKIE))
    return bool(user and user.get("is_admin"))


@router.get("/api/orderflow/status")
def orderflow_status(request: Request):
    if not allowed(request):
        return {"allowed": False}
    k = kite.status()
    return {"allowed": True, "configured": k["configured"], "connected": k["connected"],
            "market_open": kite.market_open(), "days": orderflow.days()[-30:], **orderflow.status()}


@router.get("/api/orderflow/depth")
def orderflow_depth(request: Request, code: str = Query("", max_length=40)):
    if not allowed(request):
        raise HTTPException(status_code=403, detail="Admins only")
    if not code:
        return {"status": "unknown"}
    try:
        return orderflow.live_quote(code)
    except kite.KiteAuthError:
        return {"status": "offline"}
    except requests.RequestException:
        return {"status": "error"}


@router.get("/api/orderflow/day")
def orderflow_day(request: Request, code: str = Query("", max_length=40), date: str | None = None):
    if not allowed(request):
        raise HTTPException(status_code=403, detail="Admins only")
    if date is not None and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise HTTPException(status_code=400, detail="bad date")
    if not code:
        return {"days": [], "history": [], "day": None, "recording": False}
    days = orderflow.days(code)
    d = date or (days[-1] if days else None)
    return {"days": days, "history": orderflow.history(code), "day": orderflow.load(code, d) if d else None,
            "recording": code in orderflow.status()["codes"]}
