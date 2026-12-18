"""MarginPulse: MTF pledged shares for every stock on NSE Clearing's approved list.

    cd backend
    python scripts/run_marginpulse.py            # fetch from NSE, rebuild the page's file
    python scripts/run_marginpulse.py --offline  # rebuild the file from what is already saved

scripts/marginpulse/ is the MarginPulse tracker itself (the one that builds
MarginPulse_Master.xlsx), copied in unchanged apart from site_export.py, which writes
backend/data/marginpulse/latest.json where the tracker would write the workbook.
The Deals-style page reads that file through /api/marginpulse.

Each run downloads whatever NSE daily files it is missing for the last 30 trading days
(MTF report, bhavcopy, approved-collateral list), so a run that starts from nothing
rebuilds the whole history by itself. Working files live in backend/.marginpulse_cache
(or MTF_DATA_DIR), kept between runs by actions/cache in .github/workflows/marginpulse.yml.

Issued shares change rarely and come from sources that sometimes refuse a server
(NSE's pledge feed, Yahoo), so the last known figures are kept in
backend/data/marginpulse/issued.json and loaded into a fresh database before the run.

Exit code: 0 when latest.json is in place and current, 1 when it could not be built.
A source failing on its own (say Yahoo) is printed as a warning, not a failure.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
os.environ.setdefault("MTF_DATA_DIR", str(BACKEND_DIR / ".marginpulse_cache"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from marginpulse import config, db, excel_export, site_export, update  # noqa: E402

ISSUED_FILE = site_export.OUT_FILE.parent / "issued.json"


def load_issued(conn) -> int:
    """Put the saved issued-share figures into the database for stocks it has none for."""
    try:
        saved = json.loads(ISSUED_FILE.read_text(encoding="utf-8"))["shares"]
    except (OSError, ValueError, KeyError):
        return 0
    have = {r[0] for r in conn.execute("SELECT DISTINCT isin FROM issued_shares")}
    rows = [(isin, v[0], v[1], v[2]) for isin, v in saved.items() if isin not in have]
    with conn:
        conn.executemany("INSERT OR REPLACE INTO issued_shares VALUES (?,?,?,?)", rows)
    return len(rows)


def save_issued(conn) -> None:
    """Write the newest issued-share figure per stock, only when something changed."""
    rows = conn.execute(
        "SELECT i.isin, i.shares, i.as_of, i.source FROM issued_shares i JOIN "
        "(SELECT isin, MAX(as_of) m FROM issued_shares GROUP BY isin) x "
        "ON x.isin=i.isin AND x.m=i.as_of ORDER BY i.isin").fetchall()
    shares = {r["isin"]: [r["shares"], r["as_of"], r["source"]] for r in rows if r["shares"]}
    try:
        old = json.loads(ISSUED_FILE.read_text(encoding="utf-8"))["shares"]
    except (OSError, ValueError, KeyError):
        old = {}
    if not shares or {k: v[0] for k, v in shares.items()} == {k: v[0] for k, v in old.items()}:
        return
    ISSUED_FILE.parent.mkdir(parents=True, exist_ok=True)
    ISSUED_FILE.write_text(json.dumps({"shares": shares}, separators=(",", ":")), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description="Rebuild backend/data/marginpulse/latest.json.")
    ap.add_argument("--days", type=int, default=config.BACKFILL_DAYS)
    ap.add_argument("--offline", action="store_true", help="download nothing")
    ap.add_argument("--skip-pledge", action="store_true",
                    help="skip NSE's pledge feed and the Yahoo share lookup")
    a = ap.parse_args()

    conn = db.connect()
    seeded = load_issued(conn)
    conn.close()
    if seeded:
        print(f"run_marginpulse: loaded {seeded} saved issued-share figures")

    result = {}

    def build(conn, *_, **__):
        result.update(site_export.build_site(conn))
        return result

    excel_export.build_master = build          # update.run builds the site file, not the workbook
    update.run(a.days, a.skip_pledge, False, a.offline)

    conn = db.connect()
    meta = db.get_meta(conn)
    save_issued(conn)
    conn.close()
    for source, label in config.SOURCES.items():
        if meta.get(f"problems_{source}"):
            print(f"::warning::MarginPulse, {label}: {meta[f'problems_{source}'][:400]}")
    if not result or result.get("mismatch"):
        print("::error::MarginPulse: latest.json was not rebuilt"
              + (f" cleanly; Master differs from NSE's report for {result['mismatch'][:10]}"
                 if result else f" ({meta.get('problems_excel') or 'see the log above'})"))
        return 1
    print(f"run_marginpulse: {result['rows']} stocks, MTF as of {result['mtf_date']}, prices to "
          f"{result['price_date']}, NSE report {result['report_rows']} rows; "
          f"{'file rewritten' if result['changed'] else 'no change'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
