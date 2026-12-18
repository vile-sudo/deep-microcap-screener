"""Daily updater.  Run with:  python -m mtf.update

Each run:
  1. downloads any NSE daily files still missing for the last 30 trading days
     (approved-collateral list, MTF report, bhavcopy), keeping them in the raw folder;
  2. rebuilds those days in the database from the raw files (safe to repeat: a date
     is always replaced, never duplicated);
  3. fetches NSE's pledge feed and stores a new row only where figures changed;
  4. fills in issued shares from Yahoo for companies missing from the pledge feed.
Each source is handled separately, so one failing does not stop the others.
"""
import argparse
import gzip
import json
import logging
import os
import sys
import time
from datetime import date, datetime, timedelta
from logging.handlers import RotatingFileHandler

from . import config, db
from .fetch import FetchError, NSEClient, fetch_pledge_feed
from .parser import (decode, normalise_name, parse_bhavcopy_zip, parse_collateral_csv,
                     parse_listing_csv, parse_mtf_zip, parse_pledge_json)

log = logging.getLogger("mtf")


def setup_logging() -> None:
    config.ensure_dirs()
    if log.handlers:
        return
    log.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s  %(levelname)-7s  %(message)s", "%Y-%m-%d %H:%M:%S")
    fh = RotatingFileHandler(config.LOG_PATH, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
    fh.setFormatter(fmt)
    log.addHandler(fh)
    if sys.stdout is not None:                  # no console under pythonw (scheduled runs)
        sh = logging.StreamHandler(sys.stdout)
        sh.setFormatter(fmt)
        log.addHandler(sh)


class AlreadyRunning(Exception):
    pass


class RunLock:
    """Stops two updates (e.g. scheduled + manual) running at the same time."""

    def __enter__(self):
        config.ensure_dirs()
        p = config.LOCK_PATH
        if p.exists() and time.time() - p.stat().st_mtime > 3600:
            p.unlink(missing_ok=True)           # stale lock from a crashed run
        try:
            fd = os.open(p, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise AlreadyRunning("Another update is already running.") from None
        os.write(fd, str(os.getpid()).encode())
        os.close(fd)
        return self

    def __exit__(self, *exc):
        config.LOCK_PATH.unlink(missing_ok=True)


# ---- raw files -------------------------------------------------------------
RAW_NAMES = {"prices": "bhav_{d:%Y%m%d}.zip", "collateral": "coll_{d:%Y%m%d}.csv",
             "mtf": "mrg_trading_{d:%Y%m%d}.zip"}


def raw_path(source: str, d: date):
    return config.RAW_DIR / RAW_NAMES[source].format(d=d)


def raw_dates(source: str) -> list[date]:
    prefix, _, suffix = RAW_NAMES[source].partition("{d:%Y%m%d}")
    out = []
    for p in config.RAW_DIR.glob(f"{prefix}*{suffix}"):
        try:
            out.append(datetime.strptime(p.name[len(prefix):len(prefix) + 8], "%Y%m%d").date())
        except ValueError:
            pass
    return sorted(out)


class Run:
    """Collects what happened to each source during one update."""

    def __init__(self, conn):
        self.conn = conn
        self.problems: dict[str, list[str]] = {s: [] for s in config.SOURCES}
        self.pending: dict[str, list[str]] = {s: [] for s in config.SOURCES}
        self.info: dict[str, str] = {}
        self.errors_in_a_row: dict[str, int] = {s: 0 for s in config.SOURCES}

    def problem(self, source: str, msg: str, d=None) -> None:
        self.problems[source].append(msg)
        db.log_fetch(self.conn, source, d, "error", msg)
        log.error("[%s] %s", source, msg)

    def gave_up(self, source: str) -> bool:
        return self.errors_in_a_row[source] >= 3


# ---- step 1: download ------------------------------------------------------
def ensure_file(run: Run, client: NSEClient, source: str, d: date, fetcher) -> str:
    """Make sure the raw file for (source, d) is on disk. Returns have / ok / absent / error."""
    path = raw_path(source, d)
    if path.exists() and path.stat().st_size > 0:
        return "have"
    if run.gave_up(source):
        return "error"
    try:
        data = fetcher(d)
    except FetchError as exc:
        run.errors_in_a_row[source] += 1
        run.problem(source, f"{d:%d-%b-%Y}: {exc}", d)
        if run.gave_up(source):
            run.problem(source, "Stopped trying this source after 3 failures in a row")
        return "error"
    run.errors_in_a_row[source] = 0
    if data is None:
        return "absent"
    path.write_bytes(data)
    db.log_fetch(run.conn, source, d, "ok", f"downloaded {len(data):,} bytes")
    log.info("[%s] %s downloaded", source, d)
    return "ok"


def download(run: Run, today: date, days: int) -> None:
    conn, client = run.conn, NSEClient()
    recent_cutoff = today - timedelta(days=5)
    trading_days = 0
    newer_mtf = False
    d = today
    while trading_days < days and (today - d).days <= config.MAX_LOOKBACK_CALENDAR_DAYS:
        if d.weekday() < 5 and db.last_status(conn, "prices", d) != "holiday":
            # bhavcopy tells us whether the market was open
            got = ensure_file(run, client, "prices", d, client.bhavcopy_zip)
            is_trading_day = got in ("have", "ok")
            if got == "absent":
                if d < today:
                    db.log_fetch(conn, "prices", d, "holiday", "No bhavcopy: market holiday")
                    log.info("%s  market holiday", d)
                    d -= timedelta(days=1)
                    continue
                run.pending["prices"].append(f"{d:%d-%b}")
                db.log_fetch(conn, "prices", d, "not_published", "Bhavcopy not published yet")
            trading_days += is_trading_day

            # approved-collateral list (dated the day it applies; published that morning)
            if db.last_status(conn, "collateral", d) != "unavailable" or d >= recent_cutoff:
                got = ensure_file(run, client, "collateral", d, client.collateral_csv)
                if got == "absent":
                    if d == today:
                        run.pending["collateral"].append(f"{d:%d-%b}")
                        db.log_fetch(conn, "collateral", d, "not_published", "Not published yet")
                    else:
                        msg = "NSE has no approved-collateral file for this date"
                        db.log_fetch(conn, "collateral", d, "unavailable", msg)
                        if d >= recent_cutoff:
                            run.problems["collateral"].append(f"{d:%d-%b-%Y}: {msg}")

            # MTF report (for trade date d, published the evening of the next trading day)
            if is_trading_day and d < today and (
                    db.last_status(conn, "mtf", d) != "unavailable" or d >= recent_cutoff):
                got = ensure_file(run, client, "mtf", d, client.mtf_zip)
                if got in ("have", "ok"):
                    newer_mtf = True
                elif got == "absent":
                    if not newer_mtf:
                        run.pending["mtf"].append(f"{d:%d-%b}")
                        db.log_fetch(conn, "mtf", d, "not_published", "MTF file not published yet")
                    else:
                        msg = "Market was open but NSE has no MTF file for this date"
                        db.log_fetch(conn, "mtf", d, "unavailable", msg)
                        if d >= recent_cutoff:
                            run.problems["mtf"].append(f"{d:%d-%b-%Y}: {msg}")
        d -= timedelta(days=1)


# ---- step 2: rebuild recent days from the raw files -------------------------
def rebuild(run: Run, days: int) -> None:
    conn = run.conn
    all_days = raw_dates("prices")
    if not all_days:
        return
    recent = all_days[-(days + 1):]
    first = recent[0]

    # 2a. approved list. A file dated D carries the close of the trading day before D.
    for D in [x for x in raw_dates("collateral") if x > first]:
        try:
            earlier = [t for t in all_days if t < D]
            if not earlier:
                continue
            trade = earlier[-1]
            parsed = parse_collateral_csv(decode(raw_path("collateral", D).read_bytes()))
            note = (f"{len(parsed.rows)} equities kept of {parsed.total_rows} rows; discarded "
                    + ", ".join(f"{k}: {v}" for k, v in sorted(parsed.discarded.items())))
            if parsed.warnings:
                note += "; " + "; ".join(parsed.warnings[:3])
            db.save_collateral(conn, trade.isoformat(), D.isoformat(), parsed.rows, note)
        except Exception as exc:
            run.problem("collateral", f"file dated {D:%d-%b-%Y} could not be read: {exc}", D)

    universe = db.universe(conn)

    # 2b. closing prices (bhavcopy), matched by ISIN
    symbol_maps: dict[date, dict[str, str]] = {}
    for T in recent:
        try:
            bhav = parse_bhavcopy_zip(raw_path("prices", T).read_bytes())
            symbol_maps[T] = {r.symbol: r.isin for r in bhav.values()}
            db.save_prices(conn, T.isoformat(),
                           {i: r.close for i, r in bhav.items() if i in universe})
        except Exception as exc:
            run.problem("prices", f"bhavcopy for {T:%d-%b-%Y} could not be read: {exc}", T)
    db.fill_prices_from_valuation(conn)

    # 2c. MTF report: symbols -> ISIN via that day's bhavcopy, then the approved list
    for T in [x for x in raw_dates("mtf") if x >= first]:
        try:
            report = parse_mtf_zip(raw_path("mtf", T).read_bytes())
            if report.trade_date != T:
                raise ValueError(f"file reports trade date {report.trade_date}")
            to_isin = dict(symbol_maps.get(T, {}))
            for r in conn.execute("SELECT symbol, isin FROM collateral_daily WHERE trade_date=?",
                                  (T.isoformat(),)):
                to_isin.setdefault(r["symbol"], r["isin"])
            rows = [(to_isin[r.symbol], r.symbol, r.funded_qty, r.funded_amt_lakhs)
                    for r in report.rows if to_isin.get(r.symbol) in universe]
            note = "provisional" if report.provisional else "final"
            if abs(report.sum_diff_pct) > 0.1:
                note += f"; stock amounts differ from NSE total by {report.sum_diff_pct:+.2f}%"
            db.save_mtf(conn, T.isoformat(), rows, note)
        except Exception as exc:
            run.problem("mtf", f"MTF file for {T:%d-%b-%Y} could not be read: {exc}", T)

    quality_checks(run)


def quality_checks(run: Run) -> None:
    conn = run.conn
    counts = conn.execute("SELECT trade_date, row_count FROM source_days WHERE source='collateral' "
                          "ORDER BY trade_date DESC LIMIT 2").fetchall()
    warn = ""
    if len(counts) == 2 and counts[1]["row_count"]:
        new, old = counts[0]["row_count"], counts[1]["row_count"]
        change = (new - old) / old * 100
        if abs(change) > config.EQUITY_COUNT_WARN_PCT:
            warn = (f"Equity count moved {change:+.1f}% in a day ({old} to {new}) on "
                    f"{counts[0]['trade_date']}. Check the approved-list file.")
            run.problems["collateral"].append(warn)
            log.warning(warn)
    if counts:
        latest = counts[0]["trade_date"]
        # valuation price should equal that trade date's close for nearly every stock
        row = conn.execute("""
            SELECT COUNT(*) n, SUM(ABS(c.valuation_price - p.close) < 0.011) same
              FROM collateral_daily c JOIN prices p ON p.trade_date=c.trade_date AND p.isin=c.isin
             WHERE c.trade_date=? AND p.source='bhavcopy'""", (latest,)).fetchone()
        if row["n"] and row["same"] / row["n"] < 0.9:
            msg = (f"Only {row['same']} of {row['n']} valuation prices match the bhavcopy close "
                   f"for {latest}; the trade-date alignment may be off.")
            run.problems["collateral"].append(msg)
            log.warning(msg)
        no_nse = [r["symbol"] for r in conn.execute("""
            SELECT symbol FROM collateral_daily c WHERE trade_date=? AND NOT EXISTS
              (SELECT 1 FROM prices p WHERE p.isin=c.isin AND p.source='bhavcopy')""", (latest,))]
        db.set_meta(conn, count_warning=warn, not_in_bhavcopy=", ".join(sorted(no_nse)))


# ---- step 3: pledge feed ---------------------------------------------------
def load_listing(run: Run) -> list:
    """NSE's listed-companies file, used to turn company names into ISINs."""
    path = config.RAW_DIR / "EQUITY_L.csv"
    try:
        data = NSEClient().listing_csv()
        if data:
            path.write_bytes(data)
    except FetchError as exc:
        log.warning("Listing file not refreshed (%s); using the saved copy", exc)
    if not path.exists():
        raise FetchError("NSE's listed-companies file could not be downloaded")
    return parse_listing_csv(decode(path.read_bytes()))


def update_pledge(run: Run, today: date) -> None:
    conn = run.conn
    try:
        listing = load_listing(run)
        by_name = {normalise_name(x.name): x.isin for x in listing}
        current_symbols = {r["isin"]: r["symbol"] for r in conn.execute(
            "SELECT isin, symbol FROM collateral_daily ORDER BY trade_date")}
        names = {x.isin: x.name for x in listing}
        db.save_securities(conn, [(x.isin, x.symbol, x.name) for x in listing]
                           + [(i, s, names.get(i, "")) for i, s in current_symbols.items()])

        payload = fetch_pledge_feed()
        rows = parse_pledge_json(payload)
        with gzip.open(config.RAW_DIR / f"pledge_{today:%Y%m%d}.json.gz", "wt",
                       encoding="utf-8") as fh:
            json.dump(payload, fh)
        matched = [(by_name[normalise_name(p.company_name)], p) for p in rows
                   if normalise_name(p.company_name) in by_name]
        # The figures are "as of" NSE's own date on the feed (usually the previous
        # working day), not the day we happened to download it.
        feed_dates = sorted({p.feed_date for p in rows if p.feed_date})
        as_of = min(feed_dates[-1], today.isoformat()) if feed_dates else today.isoformat()
        stats = db.save_pledge(conn, as_of, matched)
        db.save_issued(conn, as_of,
                       [(isin, p.issued_shares) for isin, p in matched], "nse_pledge_feed")
        msg = (f"{len(rows)} companies in feed, {len(matched)} matched to an ISIN; "
               f"{stats['new']} new, {stats['changed']} changed, {stats['unchanged']} unchanged")
        run.info["pledge"] = msg
        db.set_meta(conn, pledge_feed_date=feed_dates[-1] if feed_dates else "")
        db.log_fetch(conn, "pledge", today, "ok", msg)
        log.info("[pledge] %s", msg)
    except Exception as exc:
        run.problem("pledge", f"{exc.__class__.__name__}: {exc}", today)


# ---- step 4: issued shares for companies missing from the pledge feed -------
def update_issued(run: Run, today: date, force: bool) -> None:
    conn = run.conn
    try:
        latest = conn.execute("SELECT MAX(trade_date) m FROM collateral_daily").fetchone()["m"]
        if not latest:
            return
        wanted = [(r["isin"], r["symbol"]) for r in conn.execute("""
            SELECT c.isin, c.symbol FROM collateral_daily c
             WHERE c.trade_date=? AND NOT EXISTS (SELECT 1 FROM issued_shares i
                   WHERE i.isin=c.isin AND i.source='nse_pledge_feed')""", (latest,))]
        from .yahoo import fetch_shares
        res = fetch_shares(conn, wanted, force=force)
        saved = db.save_issued(conn, today.isoformat(), res["found"].items(), "yfinance")
        if res["checked"]:
            msg = (f"asked Yahoo about {res['checked']} companies: {len(res['found'])} found, "
                   f"{res['blank']} not available, {saved} new or changed")
            run.info["issued"] = msg
            db.log_fetch(conn, "issued", today, "ok", msg)
            log.info("[issued] %s", msg)
        if res["errors"]:
            run.pending["issued"].append("Yahoo was rate-limiting; the rest will be retried")
    except Exception as exc:
        run.problem("issued", f"{exc.__class__.__name__}: {exc}", today)


# ---- the run ---------------------------------------------------------------
def run(days: int = config.BACKFILL_DAYS, skip_pledge: bool = False,
        refresh_shares: bool = False, offline: bool = False) -> int:
    setup_logging()
    try:
        lock = RunLock().__enter__()
    except AlreadyRunning as exc:
        log.info(str(exc))
        return 0
    conn = db.connect()
    started = config.now_ist()
    today = started.date()
    state = Run(conn)
    log.info("=== Update started ===")
    try:
        if not offline:
            try:
                download(state, today, days)
            except Exception as exc:
                log.exception("Download step crashed")
                state.problem("prices", f"Download step crashed: {exc}")
        try:
            rebuild(state, days)
        except Exception as exc:
            log.exception("Rebuild step crashed")
            state.problem("collateral", f"Rebuild step crashed: {exc}")
        if not offline and not skip_pledge:
            update_pledge(state, today)
            update_issued(state, today, refresh_shares)
        try:                                    # rebuild the master Excel file
            from .excel_export import MASTER_NAME, build_master
            res = build_master(conn)
            state.info["excel"] = (f"Master {res['rows']} stocks; MTF_History "
                                   f"{res['date_columns']} days ({res['history_from']} to "
                                   f"{res['mtf_date']}); MTF_Report {res['report_rows']} rows")
            if res["mismatch"]:
                state.problem("excel", "Master sheet does not match MTF_Report for: "
                              + ", ".join(res["mismatch"][:20]), today)
            log.info("[excel] saved %s (%s)", res["path"], state.info["excel"])
            if res["locked"]:
                state.problem("excel", f"{MASTER_NAME} was open in Excel, so it could not be "
                              f"updated. The new data was saved as '{res['path']}'. Close the "
                              "Excel file and run Update Now again.", today)
            else:
                db.log_fetch(conn, "excel", today, "ok", state.info["excel"])
        except Exception as exc:
            log.exception("Excel export failed")
            state.problem("excel", f"{exc.__class__.__name__}: {exc}", today)
    finally:
        now = config.now_ist().isoformat(timespec="seconds")
        meta = {"last_run_at": now}
        latest = {r["source"]: r["m"] for r in conn.execute(
            "SELECT source, MAX(trade_date) m FROM source_days GROUP BY source")}
        any_problem = False
        for source in config.SOURCES:
            probs, pend = state.problems[source], state.pending[source]
            any_problem |= bool(probs)
            skipped = (offline and source in ("pledge", "issued")) or \
                      (skip_pledge and source in ("pledge", "issued"))
            if skipped:
                continue
            meta[f"status_{source}"] = "error" if probs else "ok"
            meta[f"problems_{source}"] = " | ".join(dict.fromkeys(probs))
            meta[f"pending_{source}"] = ", ".join(pend)
            meta[f"info_{source}"] = state.info.get(source, "")
            if not probs:
                meta[f"last_ok_{source}"] = now
        meta["last_run_status"] = "error" if any_problem else "ok"
        if not any_problem:
            meta["last_success_at"] = now
        summary = "; ".join(f"{s} to {latest[s]}" for s in ("collateral", "mtf", "prices")
                            if s in latest)
        meta["last_run_message"] = summary
        db.set_meta(conn, **meta)
        db.log_fetch(conn, "run", today, "run_error" if any_problem else "run_ok", summary)
        for source, probs in state.problems.items():
            for p in dict.fromkeys(probs):
                log.warning("PROBLEM [%s] %s", source, p)
        log.info("=== Update finished (%s): %s ===",
                 "WITH PROBLEMS" if any_problem else "OK", summary)
        conn.close()
        lock.__exit__()
    return 1 if any_problem else 0


def main() -> None:
    ap = argparse.ArgumentParser(description="Fetch NSE collateral, MTF, price and pledge data.")
    ap.add_argument("--days", type=int, default=config.BACKFILL_DAYS,
                    help="trading days to keep filled (default 30)")
    ap.add_argument("--skip-pledge", action="store_true",
                    help="skip the pledge feed and the Yahoo share lookup")
    ap.add_argument("--refresh-shares", action="store_true",
                    help="ask Yahoo again for every company now (normally weekly)")
    ap.add_argument("--offline", action="store_true",
                    help="download nothing; just rebuild the database from saved files")
    a = ap.parse_args()
    sys.exit(run(a.days, a.skip_pledge, a.refresh_shares, a.offline))


if __name__ == "__main__":
    main()
