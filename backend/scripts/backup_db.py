"""Consistent copy of a live SQLite database, safe while the site is serving.

    python backend/scripts/backup_db.py <database file> <copy to write>

Uses SQLite's online-backup API, then checks the copy and prints one summary line.
deploy/windows-server.ps1 runs it nightly on the server (the "Screener Backup" task).
Exit codes: 0 fine, 2 the copy failed its integrity check, 3 wrong arguments or no
database at that path.
"""
import os
import sqlite3
import sys

if len(sys.argv) != 3 or not os.path.isfile(sys.argv[1]):
    print("backup_db: usage: backup_db.py <database file> <copy to write>  (the database file must exist)")
    sys.exit(3)
source, target = sys.argv[1], sys.argv[2]
if os.path.exists(target):
    os.remove(target)

src = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
dst = sqlite3.connect(target)
src.backup(dst)
src.close()
ok = dst.execute("PRAGMA integrity_check").fetchone()[0]
counts = {}
for table in ("users", "watchlist_items", "saved_filters", "companies"):
    try:
        counts[table] = dst.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    except sqlite3.Error:
        counts[table] = "?"
dst.close()
print(f"backup_db: integrity={ok} " + " ".join(f"{k}={v}" for k, v in counts.items()))
sys.exit(0 if ok == "ok" else 2)
