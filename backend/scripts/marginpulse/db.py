"""SQLite storage. Every table holds equities only (ISIN starting INE), keyed by ISIN."""
import sqlite3
from pathlib import Path

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS collateral_daily (
    trade_date       TEXT NOT NULL,   -- trading day whose close the valuation price is
    isin             TEXT NOT NULL,
    symbol           TEXT,
    valuation_price  REAL,
    haircut_pct      REAL,
    valuation_date   TEXT,            -- date in the file name (the day the haircut applies)
    PRIMARY KEY (trade_date, isin)
);
CREATE TABLE IF NOT EXISTS mtf_daily (
    trade_date        TEXT NOT NULL,
    isin              TEXT NOT NULL,
    symbol            TEXT,
    funded_qty        INTEGER,
    funded_amt_lakhs  REAL,
    PRIMARY KEY (trade_date, isin)
);
CREATE TABLE IF NOT EXISTS prices (
    trade_date  TEXT NOT NULL,
    isin        TEXT NOT NULL,
    close       REAL,
    source      TEXT,                 -- 'bhavcopy' or 'valuation' (collateral file fallback)
    PRIMARY KEY (trade_date, isin)
);
CREATE TABLE IF NOT EXISTS promoter_pledge (
    isin                       TEXT NOT NULL,
    first_seen                 TEXT NOT NULL,  -- day this set of figures first appeared in NSE's feed
    last_seen                  TEXT,           -- last day the feed still showed these figures
    disclosure_date            TEXT,           -- company's own pledge disclosure date, if any
    shp_date                   TEXT,           -- shareholding-pattern quarter end
    company_name               TEXT,
    issued_shares              INTEGER,
    promoter_shares            INTEGER,
    promoter_pct               REAL,
    pledged_shares             INTEGER,        -- promoter shares pledged / encumbered
    pledged_pct_of_promoter    REAL,
    pledged_pct_of_total       REAL,
    depository_pledged_shares  INTEGER,        -- all pledged shares in the depository
    depository_pledged_pct     REAL,
    PRIMARY KEY (isin, first_seen)
);
CREATE TABLE IF NOT EXISTS issued_shares (
    isin    TEXT NOT NULL,
    shares  REAL,
    as_of   TEXT NOT NULL,
    source  TEXT,                     -- 'nse_pledge_feed' or 'yfinance'
    PRIMARY KEY (isin, as_of)
);
CREATE TABLE IF NOT EXISTS securities (
    isin    TEXT PRIMARY KEY,
    symbol  TEXT,
    name    TEXT
);
CREATE TABLE IF NOT EXISTS source_days (   -- which daily files have been loaded
    source      TEXT NOT NULL,
    trade_date  TEXT NOT NULL,
    row_count   INTEGER,
    note        TEXT,
    PRIMARY KEY (source, trade_date)
);
CREATE TABLE IF NOT EXISTS fetch_log (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    run_at   TEXT NOT NULL,
    source   TEXT NOT NULL,
    date     TEXT,
    status   TEXT NOT NULL,
    message  TEXT
);
CREATE INDEX IF NOT EXISTS idx_fetch_log ON fetch_log (source, date, id);
CREATE TABLE IF NOT EXISTS yahoo_checked (   -- when we last asked Yahoo about an ISIN
    isin        TEXT PRIMARY KEY,
    checked_at  TEXT
);
CREATE TABLE IF NOT EXISTS meta (
    key    TEXT PRIMARY KEY,
    value  TEXT
);
"""


def connect(path: Path | str | None = None) -> sqlite3.Connection:
    if path is None:
        config.ensure_dirs()
        path = config.DB_PATH
    conn = sqlite3.connect(str(path), timeout=30)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    return conn


def log_fetch(conn, source: str, d, status: str, message: str = "") -> None:
    conn.execute("INSERT INTO fetch_log (run_at, source, date, status, message) VALUES (?,?,?,?,?)",
                 (config.now_ist().isoformat(timespec="seconds"), source,
                  d.isoformat() if hasattr(d, "isoformat") else d, status, message))
    conn.commit()


def last_status(conn, source: str, d) -> str | None:
    row = conn.execute("SELECT status FROM fetch_log WHERE source=? AND date=? ORDER BY id DESC "
                       "LIMIT 1", (source, d.isoformat())).fetchone()
    return row["status"] if row else None


def set_meta(conn, **values) -> None:
    conn.executemany("INSERT INTO meta (key, value) VALUES (?,?) "
                     "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                     [(k, None if v is None else str(v)) for k, v in values.items()])
    conn.commit()


def get_meta(conn) -> dict:
    return {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM meta")}


def universe(conn) -> set[str]:
    """Every equity ISIN that has ever been on the approved list."""
    return {r[0] for r in conn.execute("SELECT DISTINCT isin FROM collateral_daily")}


# ---- daily files (re-loading a date replaces it: never any duplicates) ------
def save_collateral(conn, trade_date: str, valuation_date: str, rows, note: str = "") -> None:
    with conn:
        conn.execute("DELETE FROM collateral_daily WHERE trade_date=?", (trade_date,))
        conn.executemany("INSERT INTO collateral_daily VALUES (?,?,?,?,?,?)",
                         [(trade_date, r.isin, r.symbol, r.valuation_price, r.haircut_pct,
                           valuation_date) for r in rows])
        conn.execute("INSERT OR REPLACE INTO source_days VALUES ('collateral',?,?,?)",
                     (trade_date, len(rows), note))


def save_prices(conn, trade_date: str, closes: dict[str, float]) -> None:
    """closes: ISIN -> bhavcopy close, already limited to the equity universe."""
    with conn:
        conn.execute("DELETE FROM prices WHERE trade_date=?", (trade_date,))
        conn.executemany("INSERT INTO prices VALUES (?,?,?, 'bhavcopy')",
                         [(trade_date, isin, close) for isin, close in closes.items()])
        conn.execute("INSERT OR REPLACE INTO source_days VALUES ('prices',?,?,'')",
                     (trade_date, len(closes)))


def fill_prices_from_valuation(conn) -> int:
    """Where the bhavcopy has no price (e.g. BSE-only stocks) use the valuation price."""
    with conn:
        cur = conn.execute("""
            INSERT OR IGNORE INTO prices (trade_date, isin, close, source)
            SELECT c.trade_date, c.isin, c.valuation_price, 'valuation'
              FROM collateral_daily c
             WHERE c.valuation_price > 0""")
    return cur.rowcount


def save_mtf(conn, trade_date: str, rows, note: str = "") -> None:
    """rows: (isin, symbol, funded_qty, funded_amt_lakhs), limited to the equity universe."""
    with conn:
        conn.execute("DELETE FROM mtf_daily WHERE trade_date=?", (trade_date,))
        conn.executemany("INSERT INTO mtf_daily VALUES (?,?,?,?,?)",
                         [(trade_date, *r) for r in rows])
        conn.execute("INSERT OR REPLACE INTO source_days VALUES ('mtf',?,?,?)",
                     (trade_date, len(rows), note))


def save_securities(conn, rows) -> None:
    """rows: (isin, symbol, name). Existing names are kept when the new one is blank."""
    with conn:
        conn.executemany(
            "INSERT INTO securities (isin, symbol, name) VALUES (?,?,?) "
            "ON CONFLICT(isin) DO UPDATE SET symbol=excluded.symbol, "
            "name=COALESCE(NULLIF(excluded.name, ''), securities.name)", rows)


# ---- promoter pledge: a new row only when the figures change ----------------
_PLEDGE_COMPARE = ("issued_shares", "promoter_shares", "pledged_shares",
                   "depository_pledged_shares", "shp_date", "disclosure_date")


def save_pledge(conn, today: str, items) -> dict:
    """items: (isin, PledgeRow). Returns counts of new / changed / unchanged companies.

    `today` is the date the figures are "as of": NSE's own date on the feed.
    """
    latest = {r["isin"]: r for r in conn.execute(
        "SELECT p.* FROM promoter_pledge p JOIN (SELECT isin, MAX(first_seen) m FROM "
        "promoter_pledge GROUP BY isin) x ON x.isin=p.isin AND x.m=p.first_seen")}
    stats = {"new": 0, "changed": 0, "unchanged": 0}
    with conn:
        for isin, p in items:
            old = latest.get(isin)
            if old is not None and all(old[k] == getattr(p, k) for k in _PLEDGE_COMPARE):
                conn.execute("UPDATE promoter_pledge SET last_seen=? WHERE isin=? AND first_seen=?",
                             (today, isin, old["first_seen"]))
                stats["unchanged"] += 1
                continue
            stats["new" if old is None else "changed"] += 1
            conn.execute(
                "INSERT OR REPLACE INTO promoter_pledge VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (isin, today, today, p.disclosure_date, p.shp_date, p.company_name,
                 p.issued_shares, p.promoter_shares, p.promoter_pct, p.pledged_shares,
                 p.pledged_pct_of_promoter, p.pledged_pct_of_total,
                 p.depository_pledged_shares, p.depository_pledged_pct))
    return stats


def save_issued(conn, today: str, items, source: str) -> int:
    """items: (isin, shares). Adds a row only when the share count changes."""
    latest = {r["isin"]: r["shares"] for r in conn.execute(
        "SELECT i.isin, i.shares FROM issued_shares i JOIN (SELECT isin, MAX(as_of) m FROM "
        "issued_shares GROUP BY isin) x ON x.isin=i.isin AND x.m=i.as_of")}
    rows = [(isin, shares, today, source) for isin, shares in items
            if shares and shares > 0 and latest.get(isin) != shares]
    with conn:
        conn.executemany("INSERT OR REPLACE INTO issued_shares VALUES (?,?,?,?)", rows)
    return len(rows)
