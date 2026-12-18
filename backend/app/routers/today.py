"""
GET /api/today?days=3   what changed on board companies in the last `days` calendar days, one ranked row
                        per company (app/today.py): price moves with their reason, material filings, bulk
                        and block deals net of round trips, insiders dealing in the market, results due
                        within a week, and chart signals.
"""
from fastapi import APIRouter, Query

from .. import today as today_feed

router = APIRouter(tags=["today"])


@router.get("/api/today")
def today(days: int = Query(3, ge=1, le=14)):
    return today_feed.today(days)
