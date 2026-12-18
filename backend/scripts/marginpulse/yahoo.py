"""Yahoo Finance: issued shares for companies missing from NSE's pledge feed.

Best-effort. If Yahoo is unreachable nothing else is affected; the figure stays blank.
"""
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from . import config

log = logging.getLogger("mtf")
SUFFIXES = (".NS", ".BO")           # NSE first, then BSE (numeric BSE codes work with .BO)


def _yf():
    import yfinance as yf           # imported lazily: slow, and optional
    logging.getLogger("yfinance").setLevel(logging.CRITICAL)
    return yf


def _shares_one(item):
    """item: (isin, symbol). Returns (isin, shares or None, had_error)."""
    isin, symbol = item
    yf = _yf()
    had_error = False
    suffixes = (".BO",) if symbol.isdigit() else SUFFIXES
    for suffix in suffixes:
        try:
            shares = yf.Ticker(symbol + suffix).fast_info.get("shares")
            if shares and shares > 0:
                return isin, float(shares), False
        except Exception as exc:
            if "rate" in str(exc).lower() or "too many" in str(exc).lower():
                had_error = True
                time.sleep(5)
    return isin, None, had_error


def fetch_shares(conn, wanted: list[tuple[str, str]], force: bool = False,
                 workers: int = 4) -> dict:
    """Look up issued shares for (isin, symbol) pairs not checked in the last week.

    Returns {"found": {isin: shares}, "checked": n, "blank": n, "errors": n}.
    """
    cutoff = (config.now_ist() - timedelta(days=config.SHARES_MAX_AGE_DAYS)).isoformat()
    recent = set() if force else {r[0] for r in conn.execute(
        "SELECT isin FROM yahoo_checked WHERE checked_at >= ?", (cutoff,))}
    todo = [w for w in wanted if w[0] not in recent]
    out = {"found": {}, "checked": len(todo), "blank": 0, "errors": 0}
    if not todo:
        return out
    _yf()                                           # raises if yfinance cannot load
    log.info("Yahoo: looking up issued shares for %d companies...", len(todo))
    now = config.now_ist().isoformat(timespec="seconds")
    for start in range(0, len(todo), 100):
        batch = todo[start:start + 100]
        with ThreadPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(_shares_one, batch))
        good = {isin: sh for isin, sh, _ in results if sh}
        batch_errors = sum(1 for r in results if r[2])
        out["errors"] += batch_errors
        outage = batch_errors > len(batch) * 0.2 or (len(batch) >= 20 and
                                                     len(good) < len(batch) * 0.1)
        # Remember what we asked, so blanks are not retried until next week - unless
        # Yahoo looks down or is rate-limiting, in which case retry on the next run.
        done = [isin for isin, sh, err in results if sh or (not err and not outage)]
        with conn:
            conn.executemany("INSERT OR REPLACE INTO yahoo_checked VALUES (?,?)",
                             [(isin, now) for isin in done])
        out["found"].update(good)
        out["blank"] += len(done) - len(good)
        if outage:
            log.warning("Yahoo looks unavailable or is rate-limiting (%d of %d found); "
                        "the rest will be retried on the next run.", len(good), len(batch))
            break
    return out
