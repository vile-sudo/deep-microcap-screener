"""The website's copy of the master workbook: backend/data/marginpulse/latest.json.

Built from the same frames as the Excel file (excel_export._master_sheet and
_swing_sheet), so every figure on the site's MarginPulse page is the figure the
workbook shows. One row per stock carries the Master, MTF_History and Swing_Screen
columns together; NSE's own MTF report follows, row for row.

Percentages are saved as percent (1.25 means 1.25%), not as fractions.
"""
import json
import logging
import math
from datetime import date
from pathlib import Path

import pandas as pd

from . import calc, config, excel_export
from .parser import parse_mtf_zip

log = logging.getLogger("mtf")
OUT_FILE = Path(__file__).resolve().parents[2] / "data" / "marginpulse" / "latest.json"

# (key in the file, column on the Swing_Screen sheet, kind)
SWING_FIELDS = [
    ("amt_cr", "MTF amount (Rs crore)", "num2"),
    ("lev", "Leverage level", "text"),
    ("close", "Close price", "num2"),
    ("px3", "Price chg % (3 Day)", "pct"),
    ("px5", "Price chg % (1 Week)", "pct"),
    ("sit", "Situation (3 Day)", "text"),
    ("caution", "Caution", "flag:Caution"),
    ("size_ok", "Size OK", "flag:Yes"),
    ("last", "Latest close", "num2"),
    ("day", "Latest day chg %", "pct"),
    ("px21", "Price chg % (1 Month)", "pct"),
    ("off_high", "% below 1-month high", "pct"),
    ("at_high", "At 20-day high", "flag:Yes"),
    ("volx", "Volume x 20-day avg", "num2"),
    ("breakout", "Breakout", "flag:Yes"),
    ("surge", "Volume surge", "flag:Yes"),
]
MASTER_PCT = [("chg3", "MTF pledged chg % (3 Day)"), ("chg5", "MTF pledged chg % (1 Week)"),
              ("chg21", "MTF pledged chg % (1 Month)")]


def _blank(v) -> bool:
    return v is None or (isinstance(v, float) and math.isnan(v)) or v is pd.NA


def _cell(v, kind: str):
    if _blank(v):
        return None
    if kind == "int":
        return int(round(float(v)))
    if kind == "num2":
        return round(float(v), 2)
    if kind == "pct":                       # fraction -> percent
        x = float(v) * 100
        return None if math.isinf(x) else round(x, 2)
    if kind == "pct3":
        return round(float(v) * 100, 3)
    if kind.startswith("flag:"):            # "" is a real answer (no), None is "not known"
        return 1 if str(v) == kind[5:] else 0
    return str(v)


def build_payload(t: dict, day: str) -> dict:
    master, hist, dates = excel_export._master_sheet(t, day)
    swing, sdates = excel_export._swing_sheet(t, day, master)
    if master.empty:
        raise RuntimeError("the Master sheet came out empty")
    master = master.drop_duplicates("Symbol").reset_index(drop=True)
    sw = swing.drop_duplicates("Symbol").set_index("Symbol").reindex(master["Symbol"])
    hi = hist.drop_duplicates("Symbol").set_index("Symbol").reindex(master["Symbol"])

    share = sorted(dates["share_cols"].items(), key=lambda kv: kv[1][0])      # by days back
    day_cols = sorted((c for c in hist.columns if isinstance(c, date)), reverse=True)

    cols = [("sym", master["Symbol"], "text"), ("name", master["Company"], "text"),
            ("isin", master["ISIN"], "text"),
            ("issued", master["Total issued shares"], "int"),
            ("qty", master["MTF pledged shares"], "int")]
    cols += [(key, master[col], "pct") for key, col in MASTER_PCT]
    cols += [(f"pi{k}", master[label], "pct3") for label, (k, _) in share]
    cols += [(key, sw[col], kind) for key, col, kind in SWING_FIELDS]
    cols += [(f"d{i}", hi[c], "int") for i, c in enumerate(day_cols)]

    lists = [[_cell(v, kind) for v in series.tolist()] for _, series, kind in cols]
    rows = [list(r) for r in zip(*lists)]
    amt = [c[0] for c in cols].index("amt_cr")
    rows.sort(key=lambda r: (r[amt] is None, -(r[amt] or 0), r[0]))            # biggest book first

    mtf_day = dates["mtf"]
    report_rows, summary, provisional = [], None, None
    if mtf_day:
        from .update import raw_path
        rep = parse_mtf_zip(raw_path("mtf", date.fromisoformat(mtf_day)).read_bytes())
        on_master = set(master["Symbol"])
        report_rows = [[r.symbol, r.name, r.funded_qty, round(r.funded_amt_lakhs, 2),
                        1 if r.symbol in on_master else 0] for r in rep.rows]
        report_rows.sort(key=lambda r: -r[3])
        provisional = bool(rep.provisional)
        summary = {"opening_cr": round(rep.opening_lakhs / 100, 2),
                   "fresh_cr": round(rep.fresh_lakhs / 100, 2),
                   "liquidated_cr": round(rep.liquidated_lakhs / 100, 2),
                   "closing_cr": round(rep.closing_lakhs / 100, 2)}

    sit = swing["Situation (3 Day)"].value_counts().to_dict()
    return {
        "mtf_date": mtf_day,
        "price_date": sdates["price"],
        "provisional": provisional,
        "refs": {"d3": sdates["ref3"], "w1": sdates["ref5"],
                 "m1": dates["period_refs"].get("MTF pledged chg % (1 Month)"),
                 "prev": sdates["prev"], "month_ref": sdates["month_ref"],
                 "high_from": sdates["high_from"]},
        "share_dates": {f"pi{k}": d for _, (k, d) in share},
        "history_dates": [c.isoformat() for c in day_cols],
        "summary": summary,
        "counts": {"stocks": len(rows), "situations": {str(k): int(v) for k, v in sit.items()},
                   "caution": int((swing["Caution"] == "Caution").sum()),
                   "breakout": int((swing["Breakout"] == "Yes").sum()),
                   "surge": int((swing["Volume surge"] == "Yes").sum())},
        "columns": [c[0] for c in cols],
        "rows": rows,
        "report": {"columns": ["sym", "name", "qty", "amt_lakh", "on_master"], "rows": report_rows},
    }


def build_site(conn, path: Path = OUT_FILE) -> dict:
    """Write the file (only when the figures changed) and return the summary update.run logs.

    Takes the place of excel_export.build_master in a run on the site's own schedule.
    """
    t = calc.load_tables(conn)
    days = calc.loaded_days(t, "collateral")
    if not days:
        raise RuntimeError("No data in the database yet; run an update first.")
    payload = build_payload(t, days[-1])
    try:
        old = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        old = None
    if old and (payload["mtf_date"] or "") < (old.get("mtf_date") or ""):
        raise RuntimeError(f"this run only reaches MTF date {payload['mtf_date']}, older than the "
                           f"saved file ({old.get('mtf_date')}); keeping the saved file")
    changed = not old or {k: v for k, v in old.items() if k != "generated_at"} != payload
    if changed:
        doc = {"generated_at": config.now_ist().isoformat(timespec="seconds"), **payload}
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(doc, separators=(",", ":"), allow_nan=False), encoding="utf-8")
        tmp.replace(path)
    wrong = []
    if payload["report"]["rows"]:           # Master's pledged shares must equal NSE's report
        q = {r[0]: r[2] for r in payload["report"]["rows"]}
        iq = payload["columns"].index("qty")
        wrong = [r[0] for r in payload["rows"] if r[iq] is not None and q.get(r[0], 0) != r[iq]]
    return {"path": str(path), "rows": len(payload["rows"]), "changed": changed,
            "date_columns": len(payload["history_dates"]),
            "history_from": payload["history_dates"][-1] if payload["history_dates"] else None,
            "mtf_date": payload["mtf_date"], "price_date": payload["price_date"],
            "report_rows": len(payload["report"]["rows"]), "mismatch": wrong, "locked": False}
