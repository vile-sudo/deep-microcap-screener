"""Settings and file locations. Nothing here needs editing for normal use."""
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent

# Database and logs live outside OneDrive so syncing cannot lock or corrupt them.
DATA_DIR = Path(
    os.environ.get("MTF_DATA_DIR")
    or Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "MTFDashboard"
)
DB_PATH = DATA_DIR / "pledge.db"    # (the earlier all-stocks MTF database, mtf.db, is left as is)
LOG_DIR = DATA_DIR / "logs"
LOG_PATH = LOG_DIR / "update.log"
RAW_DIR = DATA_DIR / "raw"          # downloaded NSE files, kept so history can be rebuilt
LOCK_PATH = DATA_DIR / "update.lock"

WATCHLIST_PATH = APP_DIR / "watchlist.csv"

# Trading-day offsets for the three comparison periods.
PERIODS = {"Day": 1, "Week": 5, "Month": 21}
BACKFILL_DAYS = 30                  # trading days kept filled on every run (first run = backfill)
MAX_LOOKBACK_CALENDAR_DAYS = 75

ARCHIVE = "https://nsearchives.nseindia.com/content"
COLLATERAL_URL = ARCHIVE + "/equities/APPSEC_COLLVAL_{d:%d%m%Y}.csv"
MTF_URL = ARCHIVE + "/equities/mrg_trading_{d:%d%m%y}.zip"
BHAV_URL = ARCHIVE + "/cm/BhavCopy_NSE_CM_0_0_0_{d:%Y%m%d}_F_0000.csv.zip"
LISTING_URL = ARCHIVE + "/equities/EQUITY_L.csv"
NSE_HOME = "https://www.nseindia.com"
PLEDGE_PAGE = NSE_HOME + "/companies-listing/corporate-filings-pledged-data"
PLEDGE_API = NSE_HOME + "/api/corporate-pledgedata?index=equities"

REQUEST_PAUSE_SECONDS = 1.5         # gap between NSE requests
REQUEST_RETRIES = 4
SHARES_MAX_AGE_DAYS = 7             # refresh Yahoo share counts weekly
EQUITY_COUNT_WARN_PCT = 5.0         # warn if the equity count moves more than this in a day
EQUITY_SERIES = ("EQ", "BE", "BZ")

# Source names used in the log and on the dashboard.
SOURCES = {
    "collateral": "Approved list and haircut",
    "mtf": "MTF pledged shares",
    "prices": "Closing prices",
    "pledge": "Issued shares and depository pledge",
    "issued": "Issued shares (Yahoo fallback)",
    "excel": "Master Excel file",
}

IST = timezone(timedelta(hours=5, minutes=30), "IST")


def now_ist() -> datetime:
    return datetime.now(IST)


def ensure_dirs() -> None:
    for p in (DATA_DIR, LOG_DIR, RAW_DIR):
        p.mkdir(parents=True, exist_ok=True)


def read_watchlist() -> list[str]:
    """Symbols from watchlist.csv (one per line; a 'symbol' header is optional)."""
    try:
        text = WATCHLIST_PATH.read_text(encoding="utf-8-sig")
    except OSError:
        return []
    out = []
    for line in text.splitlines():
        sym = line.split(",")[0].strip().strip('"').upper()
        if sym and sym != "SYMBOL" and not sym.startswith("#") and sym not in out:
            out.append(sym)
    return out
