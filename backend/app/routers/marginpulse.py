"""
MarginPulse: shares funded under NSE's Margin Trading Facility (MTF), stock by stock.

One file, written after each trading day by scripts/run_marginpulse.py
(.github/workflows/marginpulse.yml) from NSE's MTF report, bhavcopy and
approved-collateral list:

  rows     one per stock on NSE Clearing's approved list, as arrays in the order
           of `columns`: issued shares, MTF pledged shares and amount, the change
           over 3 days / 1 week / 1 month, the price over the same days, and the
           screen's labels (situation, caution, breakout, volume surge)
  report   NSE's newest MTF report, row for row
  summary  the market-wide MTF book for that day, in Rs crore

Percentages are percent (1.25 means 1.25%). The page is frontend/static/app.js,
"MarginPulse".
"""
from fastapi import APIRouter, Request

from ..config import BASE_DIR
from ..json_file import file_response

router = APIRouter(tags=["marginpulse"])
DATA_FILE = BASE_DIR / "data" / "marginpulse" / "latest.json"


@router.get("/api/marginpulse")
def marginpulse(request: Request):
    return file_response(request, DATA_FILE,
                         {"generated_at": None, "mtf_date": None, "price_date": None,
                          "columns": [], "rows": [], "report": {"columns": [], "rows": []}})
