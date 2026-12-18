"""Master Excel file, rebuilt after every update.  Manual run:  python -m mtf.excel_export

Two sheets:
  Master       one row per approved equity: issued shares, MTF pledged shares, and the %
               change over 3 days / 1 week / 1 month (live Excel formulas).
  MTF_History  the figures those formulas look up: pledged shares 3 / 5 / 21 trading days
               earlier, and the last five days' changes.
  MTF_Report   NSE's newest Margin Trading report, row for row.

Laid out for VLOOKUP: one header row, the symbol in column A, real numbers and dates, no
merged cells. The formula cells are saved together with their results, so another workbook
can read them from this file while it is closed.
"""
import logging
import shutil
from datetime import date, datetime

import pandas as pd

from . import calc, config, db

log = logging.getLogger("mtf")
MASTER_NAME = "MarginPulse_Master.xlsx"
MASTER_PATH = config.APP_DIR / MASTER_NAME
# Name used when the master file is open in Excel and cannot be replaced. Deliberately not
# "(new)", so it can never overwrite a copy someone is working in.
PENDING_SUFFIX = " (update pending)"
# Master sheet: % change in MTF pledged shares over N trading days, the column holding the
# pledged shares N trading days earlier, and how many daily columns to show.
PERIODS = [  # (percent column, earlier-figure column, trading days back)
    ("MTF pledged chg % (3 Day)", "MTF pledged shares 3 trading days earlier", 3),
    ("MTF pledged chg % (1 Week)", "MTF pledged shares 5 trading days earlier", 5),
    ("MTF pledged chg % (1 Month)", "MTF pledged shares 21 trading days earlier", 21),
]
DAILY_COLUMNS = 5                   # days of history shown on the MTF_History sheet
BREAKDOWN_DAYS = 0                  # day-wise % columns on the Master sheet (0 = not shown)
TRAIL_KS = ()                       # "3 Day %" as it stood N trading days ago (none shown)
TRAIL_WINDOW = 3                    # the figure being trailed is the 3-trading-day change
SHARE_KS = (0, 2, 3, 5)             # "% of issued shares pledged": now, 2, 3 and 5 trading days ago


def level_name(n: int) -> str:
    """Heading of the MTF_History column holding pledged shares N trading days earlier."""
    return f"MTF pledged shares {n} trading day{'s' if n != 1 else ''} earlier"
ROLLING_HISTORY = True              # True: always the last 5 days. False: keep adding days
MAX_DAILY_COLUMNS = 500             # cap when not rolling (about 2 years)
HISTORY_SHEET = "MTF_History"
SWING_SHEET = "Swing_Screen"
SWING_MIN_AMOUNT_CR = 10.0          # positions smaller than this are marked "No" under Size OK
SWING_FLAT_PCT = 0.01               # a 3-day pledge change smaller than 1% counts as "Flat"
SWING_PRICE_FLAT_PCT = 0.01         # a 3-day price change smaller than 1% counts as "price flat"
CAUTION_PCT = 0.02                  # Caution: pledge up 2%+ over a week while price is down 2%+
HIGH_LOOKBACK = 20                  # "20-day high" and "20-day average volume"
BREAKOUT_VOLUME_X = 1.5             # Breakout: at a 20-day high on at least 1.5x normal volume
SURGE_VOLUME_X, SURGE_PRICE_PCT = 2.0, 0.03   # Volume surge: up 3%+ on at least 2x normal volume
LEVERAGE_LEVELS = [(0.05, "Very high"), (0.02, "High"), (0.01, "Medium")]   # else "Low"

FMT_INT, FMT_NUM, FMT_PCT, FMT_DATE = "#,##0", "#,##0.00", "0.00%", "dd-mmm-yyyy"
HEADER_BLUE = "#1757AC"


def _d(iso):
    return None if iso is None or pd.isna(iso) else datetime.strptime(str(iso)[:10], "%Y-%m-%d").date()


def _nice(iso) -> str:
    return "n/a" if not iso else datetime.strptime(str(iso)[:10], "%Y-%m-%d").strftime("%d-%b-%Y")


def _master_sheet(t: dict, day: str, history_start: str | None = None
                  ) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Returns (Master frame, MTF_History frame, dates).

    MTF_History gets one column for every MTF day from `history_start` onwards, so each
    day's update adds a column and nothing is dropped. Without a start date it shows the
    last DAILY_COLUMNS days.
    """
    s = calc.snapshot(t, day).sort_values("symbol").reset_index(drop=True)
    mtf_day = calc.mtf_day_for(t, day)
    out = pd.DataFrame({
        "Symbol": s["symbol"].astype(str),
        "Company": s["name"],
        "ISIN": s["isin"],
        "Total issued shares": s["issued_shares"],
        "MTF pledged shares": s["mtf_qty"],
    })
    need = max(max(n for _, _, n in PERIODS), DAILY_COLUMNS) + 1
    all_days = [d for d in calc.loaded_days(t, "mtf") if d <= (mtf_day or "")]
    if history_start is None:
        history_start = all_days[-DAILY_COLUMNS] if len(all_days) >= DAILY_COLUMNS else (
            all_days[0] if all_days else "")
    since = [d for d in all_days if d >= history_start][-MAX_DAILY_COLUMNS:]
    mtf_days = all_days[-max(need, len(since) + 1):]
    m = t["mtf"][t["mtf"]["trade_date"].isin(mtf_days)]
    qty = m.pivot_table(index="isin", columns="trade_date", values="funded_qty", aggfunc="last")
    # not in a day's report = 0 pledged that day; BSE-only stocks have no MTF at all = blank
    qty = qty.reindex(index=s["isin"], columns=mtf_days).fillna(0.0)
    qty[s["isin"].isin(list(calc.bse_only_isins(t))).to_numpy()] = float("nan")

    # % change: (latest - N trading days earlier) / N trading days earlier
    earlier, period_refs = {}, {}
    for pct_col, ref_col, n in PERIODS:
        if len(mtf_days) > n:
            now, then = qty[mtf_days[-1]], qty[mtf_days[-1 - n]]
            out[pct_col] = ((now - then) / then.where(then > 0)).to_numpy()
            earlier[ref_col] = then.to_numpy()
            period_refs[pct_col] = mtf_days[-1 - n]
        else:                                           # not enough history yet
            out[pct_col] = float("nan")
            earlier[ref_col] = float("nan")
            period_refs[pct_col] = None

    # the last few days, one column per date: that day's change (newest date first)
    chg = qty.diff(axis=1).iloc[:, 1:]                  # each day minus the previous MTF day
    daily = sorted((d for d in chg.columns if d in set(since)), reverse=True)
    # day-wise breakdown: each day's % change versus the day before (newest first)
    day_cols = {}
    for k, d in enumerate(daily[:BREAKDOWN_DAYS]):
        before = qty[d] - chg[d]                        # pledged shares at the end of the day before
        label = f"Day chg % ({_d(d).strftime('%d-%b')})"
        out[label] = (chg[d] / before.where(before > 0)).to_numpy()
        day_cols[label] = (k, d)
    # the 3 Day % as it stood on each of the previous days:
    # (pledged k days ago - pledged k+3 days ago) / pledged k+3 days ago
    trail_cols = {}
    for k in TRAIL_KS:
        if len(mtf_days) > k + TRAIL_WINDOW:
            d_k = mtf_days[-1 - k]
            then, base = qty[d_k], qty[mtf_days[-1 - k - TRAIL_WINDOW]]
            label = f"3 Day chg % {k} days earlier ({_d(d_k).strftime('%d-%b')})"
            out[label] = ((then - base) / base.where(base > 0)).to_numpy()
            trail_cols[label] = (k, d_k, mtf_days[-1 - k - TRAIL_WINDOW])
            for n in (k, k + TRAIL_WINDOW):             # the two figures its formula needs
                earlier.setdefault(level_name(n), qty[mtf_days[-1 - n]].to_numpy())
    # MTF pledged shares as a % of total issued shares: now, and 3 and 5 trading days ago
    share_cols = {}
    issued = pd.Series(out["Total issued shares"].to_numpy(), index=qty.index, dtype="float64")
    for k in SHARE_KS:
        if len(mtf_days) > k:
            d_k = mtf_days[-1 - k]
            when = "now" if k == 0 else f"{k} days earlier"
            label = f"% of issued shares pledged {when} ({_d(d_k).strftime('%d-%b')})"
            out[label] = (qty[d_k] / issued.where(issued > 0)).to_numpy()
            share_cols[label] = (k, d_k)
            if k:
                earlier.setdefault(level_name(k), qty[d_k].to_numpy())
    hist = pd.DataFrame({"Symbol": out["Symbol"]})
    main = [ref_col for _, ref_col, _ in PERIODS]       # 3 / 5 / 21 days earlier stay in B, C, D
    extra = sorted((c for c in earlier if c not in main), key=lambda c: int(c.split()[3]))
    for ref_col in main + extra:                        # the figures the formulas use
        hist[ref_col] = earlier[ref_col]
    level_dates = {level_name(n): mtf_days[-1 - n] for n in range(1, len(mtf_days))
                   if level_name(n) in earlier}
    for d in daily:
        hist[_d(d)] = chg[d].to_numpy()
    dates = {"price": day, "mtf": mtf_day, "n_dates": len(daily), "period_refs": period_refs,
             "history_start": history_start, "oldest": min(daily) if daily else None,
             "day_cols": day_cols, "trail_cols": trail_cols, "share_cols": share_cols, "level_dates": level_dates,
             "n_levels": len(earlier)}
    return out, hist, dates


def _volumes(price_days: list[str]) -> pd.DataFrame:
    """Shares traded per ISIN (columns) per day (rows), read from the saved NSE bhavcopies."""
    from .parser import parse_bhavcopy_zip
    from .update import raw_path
    out = {}
    for d in price_days:
        try:
            rows = parse_bhavcopy_zip(raw_path("prices", _d(d)).read_bytes())
            out[d] = {isin: r.volume for isin, r in rows.items()}
        except Exception as exc:                        # a missing day just leaves a gap
            log.warning("Volume not available for %s: %s", d, exc)
    return pd.DataFrame(out).T.sort_index()


def _swing_sheet(t: dict, day: str, master: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Screening sheet: how heavily each stock is margined, and whether leverage and price
    moved together over the last 3 and 5 trading days. Dates match the Master sheet."""
    s = calc.snapshot(t, day).sort_values("symbol").reset_index(drop=True)
    mtf_day = calc.mtf_day_for(t, day)
    days = [d for d in calc.loaded_days(t, "mtf") if d <= (mtf_day or "")]
    px = t["prices"].pivot_table(index="isin", columns="trade_date", values="close", aggfunc="last")

    def close_on(d):
        return px[d].reindex(s["isin"]).to_numpy() if d is not None and d in px.columns else float("nan")

    ref3 = days[-4] if len(days) > 3 else None
    ref5 = days[-6] if len(days) > 5 else None
    m = master.set_index("Symbol")
    sym = s["symbol"].astype(str)
    out = pd.DataFrame({
        "Symbol": sym,
        "Company": s["name"],
        "MTF amount (Rs crore)": s["mtf_amt_cr"].round(2),
        "MTF pledged shares": s["mtf_qty"],
        "% of issued shares on margin": s["mtf_qty"] / s["issued_shares"].where(s["issued_shares"] > 0),
    })
    pct = out["% of issued shares on margin"]
    level = pd.Series("Low", index=out.index)
    for cut, label in reversed(LEVERAGE_LEVELS):
        level[pct >= cut] = label
    out["Leverage level"] = level.where(pct.notna(), None)
    out["Pledge chg % (3 Day)"] = m["MTF pledged chg % (3 Day)"].reindex(sym).to_numpy()
    out["Pledge chg % (1 Week)"] = m["MTF pledged chg % (1 Week)"].reindex(sym).to_numpy()
    close = close_on(mtf_day)
    out["Close price"] = close
    out["Price chg % (3 Day)"] = close / close_on(ref3) - 1
    out["Price chg % (1 Week)"] = close / close_on(ref5) - 1

    g, j = out["Pledge chg % (3 Day)"], out["Price chg % (3 Day)"]
    situation = pd.Series(None, index=out.index, dtype="object")
    known = g.notna() & j.notna()
    p_up, p_dn = g >= SWING_FLAT_PCT, g <= -SWING_FLAT_PCT
    x_up, x_dn = j >= SWING_PRICE_FLAT_PCT, j <= -SWING_PRICE_FLAT_PCT
    x_flat = ~x_up & ~x_dn
    situation[known & ~p_up & ~p_dn] = "Flat"
    situation[known & p_up & x_flat] = "Pledge up, price flat"
    situation[known & p_dn & x_flat] = "Pledge down, price flat"
    situation[known & p_up & x_up] = "Leveraged buying"
    situation[known & p_up & x_dn] = "Adding into fall"
    situation[known & p_dn & x_dn] = "Unwinding"
    situation[known & p_dn & x_up] = "Deleveraging"
    out["Situation (3 Day)"] = situation
    h, k = out["Pledge chg % (1 Week)"], out["Price chg % (1 Week)"]
    caution = pd.Series("", index=out.index, dtype="object")
    caution[(h >= CAUTION_PCT) & (k <= -CAUTION_PCT)] = "Caution"
    out["Caution"] = caution.where(h.notna() & k.notna(), None)
    size_ok = pd.Series("No", index=out.index)
    size_ok[out["MTF amount (Rs crore)"] >= SWING_MIN_AMOUNT_CR] = "Yes"
    out["Size OK"] = size_ok.where(out["MTF amount (Rs crore)"].notna(), None)

    # ---- latest price day: has the move already happened, and is one starting today? ----
    pdays = [d for d in px.columns if d <= day]
    last = pdays[-1]
    win = px[pdays[-(HIGH_LOOKBACK + 2):]].reindex(s["isin"])       # last 22 closes
    latest = win[last].to_numpy()
    prev_day = pdays[-2] if len(pdays) > 1 else None
    month_ref = pdays[-22] if len(pdays) > 21 else None
    out["Latest close"] = latest
    out["Latest day chg %"] = latest / close_on(prev_day) - 1
    out["Price chg % (1 Month)"] = latest / close_on(month_ref) - 1
    out["% below 1-month high"] = latest / win.max(axis=1).to_numpy() - 1
    prior_high = win[pdays[-(HIGH_LOOKBACK + 1):-1]].max(axis=1).to_numpy()   # previous 20 closes
    at_high = pd.Series(None, index=out.index, dtype="object")
    ok = pd.notna(latest) & pd.notna(prior_high)
    at_high[ok] = "No"
    at_high[ok & (latest >= prior_high)] = "Yes"
    out["At 20-day high"] = at_high
    vol = _volumes(pdays[-(HIGH_LOOKBACK + 1):]).reindex(columns=s["isin"])
    if last in vol.index and len(vol) > 5:
        avg = vol.drop(index=last).mean()
        out["Volume x 20-day avg"] = (vol.loc[last] / avg.where(avg > 0)).round(2).to_numpy()
    else:
        out["Volume x 20-day avg"] = float("nan")
    ratio, chg1 = out["Volume x 20-day avg"], out["Latest day chg %"]
    breakout = pd.Series(None, index=out.index, dtype="object")
    have = ratio.notna() & at_high.notna()
    breakout[have] = "No"
    breakout[have & (at_high == "Yes") & (ratio >= BREAKOUT_VOLUME_X) & (chg1 > 0)] = "Yes"
    out["Breakout"] = breakout
    surge = pd.Series(None, index=out.index, dtype="object")
    have = ratio.notna() & chg1.notna()
    surge[have] = "No"
    surge[have & (ratio >= SURGE_VOLUME_X) & (chg1 >= SURGE_PRICE_PCT)] = "Yes"
    out["Volume surge"] = surge

    out = out.sort_values("MTF amount (Rs crore)", ascending=False, na_position="last"
                          ).reset_index(drop=True)
    return out, {"mtf": mtf_day, "ref3": ref3, "ref5": ref5, "price": last, "prev": prev_day,
                 "month_ref": month_ref, "high_from": pdays[-(HIGH_LOOKBACK + 1)]}



def _mtf_report_sheet(mtf_day: str | None, master: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """NSE's MTF report for `mtf_day`, row for row as NSE publishes it, plus a column
    showing which rows feed the Master sheet."""
    cols = ["Symbol", "Name", "Qty Fin by all the members(No.of Shares)",
            "Amt Fin by all the members(Rs. In Lakhs)", "On Master sheet"]
    if not mtf_day:
        return pd.DataFrame(columns=cols), {}
    from .parser import parse_mtf_zip
    from .update import raw_path
    report = parse_mtf_zip(raw_path("mtf", _d(mtf_day)).read_bytes())
    on_master = set(master["Symbol"])
    df = pd.DataFrame(
        [(r.symbol, r.name, r.funded_qty, r.funded_amt_lakhs,
          "Yes" if r.symbol in on_master else "No") for r in report.rows], columns=cols)
    # check the mapping: Master column E must equal this sheet's quantity for the same symbol
    qty = dict(zip(df["Symbol"], df[cols[2]]))
    m = master.dropna(subset=["MTF pledged shares"])
    wrong = [sym for sym, q in zip(m["Symbol"], m["MTF pledged shares"]) if qty.get(sym, 0) != q]
    info = {"rows": len(df), "mapped": int((df["On Master sheet"] == "Yes").sum()),
            "mismatch": wrong, "provisional": report.provisional}
    return df, info


# ---- writing ---------------------------------------------------------------
def _col_letter(idx: int) -> str:
    from xlsxwriter.utility import xl_col_to_name
    return xl_col_to_name(idx)


def _write_sheet(wb, name: str, df: pd.DataFrame, formats: dict, widths: dict,
                 freeze_cols: int, header_height: float, formulas: dict | None = None,
                 notes: dict | None = None):
    """Write a DataFrame as a plain table. formats: column name -> number format (dates in the
    header get the date-column format under the key None). formulas: column name -> function
    (excel_row_number) -> formula text; the cell keeps the DataFrame value as its saved result."""
    ws = wb.add_worksheet(name)
    head = {"bold": True, "font_color": "#FFFFFF", "bg_color": HEADER_BLUE, "text_wrap": True,
            "align": "center", "valign": "vcenter", "border": 1, "border_color": "#FFFFFF"}
    f_head = wb.add_format(head)
    f_head_date = wb.add_format({**head, "num_format": FMT_DATE})
    cache: dict = {}

    def fmt(num_format):
        if num_format not in cache:
            cache[num_format] = wb.add_format({"num_format": num_format}) if num_format else None
        return cache[num_format]

    formulas, notes = formulas or {}, notes or {}
    for j, col in enumerate(df.columns):
        is_date = isinstance(col, date)
        if is_date:
            ws.write_datetime(0, j, datetime(col.year, col.month, col.day), f_head_date)
        else:
            ws.write_string(0, j, str(col), f_head)
        if col in notes:
            ws.write_comment(0, j, notes[col], {"x_scale": 2.6, "y_scale": 1.6})
        cell_fmt = fmt(formats.get(None if is_date else col))
        make = formulas.get(col)
        for i, v in enumerate(df[col].tolist(), start=1):
            blank = v is None or (isinstance(v, float) and v != v)
            if make:                                    # live formula + its saved result
                ws.write_formula(i, j, make(i + 1), cell_fmt, "" if blank else v)
            elif blank:
                continue
            elif isinstance(v, (int, float)):
                ws.write_number(i, j, v, cell_fmt)
            else:
                ws.write_string(i, j, str(v))           # symbols stay text, even 544937
        ws.set_column(j, j, widths.get(None if is_date else col, 14))
    ws.set_row(0, header_height)
    ws.freeze_panes(1, freeze_cols)
    if len(df.columns):
        ws.autofilter(0, 0, len(df), len(df.columns) - 1)
    return ws


def build_master(conn=None, path=MASTER_PATH) -> dict:
    """Write the master workbook and return a summary of what went into it."""
    import xlsxwriter
    own = conn is None
    conn = conn or db.connect()
    try:
        t = calc.load_tables(conn)
        days = calc.loaded_days(t, "collateral")
        if not days:
            raise RuntimeError("No data in the database yet; run an update first.")
        # Rolling history: MTF_History shows the last DAILY_COLUMNS days. Each update adds
        # the new day at the front and the oldest day drops off. (To keep every day
        # instead, set ROLLING_HISTORY = False.)
        start = None if ROLLING_HISTORY else db.get_meta(conn).get("excel_history_start")
        master, hist, dates = _master_sheet(t, days[-1], start)
        if not ROLLING_HISTORY and not start and dates["history_start"]:
            db.set_meta(conn, excel_history_start=dates["history_start"])
        swing, swing_dates = _swing_sheet(t, days[-1], master)
    finally:
        if own:
            conn.close()
    report, rep = _mtf_report_sheet(dates["mtf"], master)
    if rep.get("mismatch"):
        log.warning("Master sheet and MTF report disagree for: %s", ", ".join(rep["mismatch"][:20]))

    letter = {c: _col_letter(i) for i, c in enumerate(master.columns)}
    now_col = letter["MTF pledged shares"]
    hcols = list(hist.columns)
    # Look-up range covers Symbol plus the "earlier" columns only (A:D). Those stay in fixed
    # positions while date columns are added to their right, so the formula never changes.
    last = _col_letter(dates["n_levels"])
    formulas, notes, formula_text = {}, {}, {}
    formats = {"Total issued shares": FMT_INT, "MTF pledged shares": FMT_INT, None: FMT_INT}
    widths = {"Symbol": 15, "Company": 34, "ISIN": 15, "Total issued shares": 17,
              "MTF pledged shares": 15, None: 13}

    def make_formula(row: int, index: int) -> str:
        look = f"VLOOKUP($A{row},{HISTORY_SHEET}!$A:${last},{index},FALSE)"
        return f'=IFERROR(IF(N({look})>0,(${now_col}{row}-{look})/{look},""),"")'

    for pct_col, ref_col, n in PERIODS:
        index = hcols.index(ref_col) + 1                # column number on the history sheet
        formulas[pct_col] = (lambda r, index=index: make_formula(r, index))
        formula_text[pct_col] = make_formula(2, index)
        since = _nice(dates["period_refs"].get(pct_col))
        ref_letter = _col_letter(index - 1)
        notes[pct_col] = (
            f"Formula: (column {now_col} - earlier figure) / earlier figure.\n"
            f"The earlier figure is looked up by Symbol in column {ref_letter} of the "
            f"{HISTORY_SHEET} sheet: MTF pledged shares on {since}, {n} trading days before "
            f"{_nice(dates['mtf'])} (weekends and holidays not counted).\n"
            f"Blank if nothing was pledged on {since}.")
    first_day = dates["n_levels"] + 1                   # MTF_History column index of the newest day
    first_letter = _col_letter(first_day)

    def make_day_formula(row: int, k: int) -> str:
        col = _col_letter(first_day + k)
        m = f"MATCH($A{row},{HISTORY_SHEET}!$A:$A,0)"
        change = f"INDEX({HISTORY_SHEET}!${col}:${col},{m})"
        # pledged shares before that day = today's figure minus every change from that day on
        before = f"(${now_col}{row}-SUM(INDEX({HISTORY_SHEET}!${first_letter}:${col},{m},0)))"
        return f'=IFERROR(IF({before}>0,{change}/{before},""),"")'

    def make_trail_formula(row: int, k: int) -> str:
        then = (f"VLOOKUP($A{row},{HISTORY_SHEET}!$A:${last},"
                f"{hcols.index(level_name(k)) + 1},FALSE)")
        base = (f"VLOOKUP($A{row},{HISTORY_SHEET}!$A:${last},"
                f"{hcols.index(level_name(k + TRAIL_WINDOW)) + 1},FALSE)")
        return f'=IFERROR(IF(N({base})>0,({then}-{base})/{base},""),"")'

    for label, (k, d_k, d_base) in dates["trail_cols"].items():
        formulas[label] = (lambda r, k=k: make_trail_formula(r, k))
        formula_text[label] = make_trail_formula(2, k)
        formats[label], widths[label] = FMT_PCT, 14
        notes[label] = (
            f"The 3 Day figure as it stood {k} trading day{'s' if k > 1 else ''} ago: change in "
            f"MTF pledged shares from {_nice(d_base)} to {_nice(d_k)}.\n"
            f"Formula: (pledged on {_nice(d_k)} - pledged on {_nice(d_base)}) / pledged on "
            f"{_nice(d_base)}, both read from the {HISTORY_SHEET} sheet.\n"
            "Compare with column F to see whether the 3-day change is speeding up or fading.")

    issued_col = letter["Total issued shares"]

    def make_share_formula(row: int, k: int) -> str:
        if k == 0:
            qty_ref = f"${now_col}{row}"
        else:
            qty_ref = (f"VLOOKUP($A{row},{HISTORY_SHEET}!$A:${last},"
                       f"{hcols.index(level_name(k)) + 1},FALSE)")
        return (f'=IFERROR(IF(OR(N(${issued_col}{row})<=0,{qty_ref}=""),"",'
                f'{qty_ref}/${issued_col}{row}),"")')

    for label, (k, d_k) in dates["share_cols"].items():
        formulas[label] = (lambda r, k=k: make_share_formula(r, k))
        formula_text[label] = make_share_formula(2, k)
        formats[label], widths[label] = FMT_PCT, 14
        where = (f"column {now_col}" if k == 0 else
                 f"column {_col_letter(hcols.index(level_name(k)))} of the {HISTORY_SHEET} sheet")
        notes[label] = (
            f"MTF pledged shares on {_nice(d_k)} as a % of total issued shares.\n"
            f"Formula: MTF pledged shares on {_nice(d_k)} ({where}) / Total issued shares "
            f"(column {issued_col}).\n"
            "Total issued shares is the latest figure; it rarely changes.")

    n_days = len(dates["day_cols"])
    for label, (k, d) in dates["day_cols"].items():
        formulas[label] = (lambda r, k=k: make_day_formula(r, k))
        formula_text[label] = make_day_formula(2, k)
        part = "3 Day and 1 Week" if k < 3 else "1 Week"
        notes[label] = (
            f"Change in MTF pledged shares on {_nice(d)} alone, as a % of the pledged shares at "
            f"the end of the previous trading day. Part of the {part} figure.\n"
            f"The day's change in shares is read from column {_col_letter(first_day + k)} of the "
            f"{HISTORY_SHEET} sheet.\n"
            "Day-wise percentages compound: (1+day1) x (1+day2) x (1+day3) - 1 gives the 3 Day "
            "figure, so they add up to it only approximately.")

    notes["MTF pledged shares"] = (f"As of {_nice(dates['mtf'])}: the Qty Fin column of NSE's MTF "
                                   "report for the same symbol (see the MTF_Report sheet).")
    hist_notes = {name: (f"MTF pledged shares on {_nice(d)}. Used by formulas on the Master sheet.")
                  for name, d in dates["level_dates"].items()}

    hist_formats, hist_widths = {None: FMT_INT}, {"Symbol": 15, None: 13}
    for pct_col, ref_col, _ in PERIODS:
        formats[pct_col], widths[pct_col] = FMT_PCT, 15
    for label in dates["day_cols"]:
        formats[label], widths[label] = FMT_PCT, 12
        hist_formats[ref_col], hist_widths[ref_col] = FMT_INT, 19
    for name in dates["level_dates"]:
        hist_formats[name], hist_widths[name] = FMT_INT, 19

    config.ensure_dirs()
    tmp = config.DATA_DIR / ("building_" + path.name)   # build outside OneDrive, then copy
    wb = xlsxwriter.Workbook(str(tmp))
    wb.set_calc_mode("auto")
    _write_sheet(wb, "Master", master, formats, widths, freeze_cols=5, header_height=48,
                 formulas=formulas, notes=notes)
    # ---- Swing_Screen: live formulas that read the Master sheet ----
    sw = {c: _col_letter(i) for i, c in enumerate(swing.columns)}
    c_qty, c_pct = sw["MTF pledged shares"], sw["% of issued shares on margin"]
    c_g, c_j = sw["Pledge chg % (3 Day)"], sw["Price chg % (3 Day)"]
    c_amt = sw["MTF amount (Rs crore)"]
    c_h, c_k = sw["Pledge chg % (1 Week)"], sw["Price chg % (1 Week)"]
    c_hi, c_vol, c_day = sw["At 20-day high"], sw["Volume x 20-day avg"], sw["Latest day chg %"]
    hi, mid, lo = (cut for cut, _ in LEVERAGE_LEVELS)
    swing_formulas = {
        "% of issued shares on margin": lambda r: (
            f'=IFERROR(${c_qty}{r}/VLOOKUP($A{r},Master!$A:$D,4,FALSE),"")'),
        "Leverage level": lambda r: (
            f'=IF(${c_pct}{r}="","",IF(${c_pct}{r}>={hi},"Very high",IF(${c_pct}{r}>={mid},"High",'
            f'IF(${c_pct}{r}>={lo},"Medium","Low"))))'),
        "Pledge chg % (3 Day)": lambda r: f'=IFERROR(VLOOKUP($A{r},Master!$A:$H,6,FALSE),"")',
        "Pledge chg % (1 Week)": lambda r: f'=IFERROR(VLOOKUP($A{r},Master!$A:$H,7,FALSE),"")',
        "Situation (3 Day)": lambda r: (
            f'=IF(OR(${c_g}{r}="",${c_j}{r}=""),"",IF(ABS(${c_g}{r})<{SWING_FLAT_PCT},"Flat",'
            f'IF(ABS(${c_j}{r})<{SWING_PRICE_FLAT_PCT},'
            f'IF(${c_g}{r}>0,"Pledge up, price flat","Pledge down, price flat"),'
            f'IF(${c_g}{r}>0,IF(${c_j}{r}>0,"Leveraged buying","Adding into fall"),'
            f'IF(${c_j}{r}<0,"Unwinding","Deleveraging")))))'),
        "Caution": lambda r: (
            f'=IF(OR(${c_h}{r}="",${c_k}{r}=""),"",'
            f'IF(AND(${c_h}{r}>={CAUTION_PCT},${c_k}{r}<=-{CAUTION_PCT}),"Caution",""))'),
        "Breakout": lambda r: (
            f'=IF(OR(${c_hi}{r}="",${c_vol}{r}=""),"",IF(AND(${c_hi}{r}="Yes",'
            f'${c_vol}{r}>={BREAKOUT_VOLUME_X},N(${c_day}{r})>0),"Yes","No"))'),
        "Volume surge": lambda r: (
            f'=IF(OR(${c_vol}{r}="",${c_day}{r}=""),"",IF(AND(${c_vol}{r}>={SURGE_VOLUME_X:g},'
            f'${c_day}{r}>={SURGE_PRICE_PCT}),"Yes","No"))'),
        "Size OK": lambda r: (
            f'=IF(${c_amt}{r}="","",IF(${c_amt}{r}>={SWING_MIN_AMOUNT_CR:g},"Yes","No"))'),
    }
    d_now, d3, d5 = _nice(swing_dates["mtf"]), _nice(swing_dates["ref3"]), _nice(swing_dates["ref5"])
    d_last = _nice(swing_dates["price"])
    swing_notes = {
        "MTF amount (Rs crore)": f"Money borrowed under MTF for this stock on {d_now} "
                                 "(NSE's Amt Fin, converted from Rs lakh to Rs crore).",
        "% of issued shares on margin": "MTF pledged shares / total issued shares. Shows how much "
                                        "of the company is held on borrowed money. Typical stock: "
                                        "about 0.5%.",
        "Leverage level": "From the previous column: Low = under 1%, Medium = 1% to 2%, "
                          "High = 2% to 5%, Very high = 5% or more.",
        "Pledge chg % (3 Day)": f"Change in MTF pledged shares, {d_now} versus {d3}. "
                                "Read from the Master sheet.",
        "Pledge chg % (1 Week)": f"Change in MTF pledged shares, {d_now} versus {d5}. "
                                 "Read from the Master sheet.",
        "Close price": f"NSE closing price on {d_now}, the same day as the MTF figures. "
                       "Used for the Situation label. See 'Latest close' for the newest price.",
        "Price chg % (3 Day)": f"Close on {d_now} versus close on {d3}.",
        "Price chg % (1 Week)": f"Close on {d_now} versus close on {d5}.",
        "Situation (3 Day)": "Pledge and price over the same 3 trading days. A move must be at "
                             "least 1% to count.\n"
                             "Leveraged buying = pledge up, price up.\n"
                             "Adding into fall = pledge up, price down.\n"
                             "Unwinding = pledge down, price down.\n"
                             "Deleveraging = pledge down, price up.\n"
                             "Pledge up / down, price flat = price moved less than 1%.\n"
                             "Flat = pledge changed by less than 1%.",
        "Caution": "Shows Caution when pledged shares rose 2% or more over the week while the "
                   "price fell 2% or more: borrowed money is being added to a falling stock.",
        "Latest close": f"NSE closing price on {d_last}, the newest price day. This is one "
                        f"trading day AHEAD of the MTF figures ({d_now}).",
        "Latest day chg %": f"Close on {d_last} versus close on {_nice(swing_dates['prev'])}.",
        "Price chg % (1 Month)": f"Close on {d_last} versus close on "
                                 f"{_nice(swing_dates['month_ref'])} (21 trading days earlier). A "
                                 "large figure means the move has already happened.",
        "% below 1-month high": f"How far the close on {d_last} is below the highest close of the "
                                "last 22 trading days. 0% means it is at the high; -10% means it "
                                "has already fallen 10% from its recent peak.",
        "At 20-day high": f"Yes if the close on {d_last} is at or above the highest close of the "
                          f"previous {HIGH_LOOKBACK} trading days (since "
                          f"{_nice(swing_dates['high_from'])}).",
        "Volume x 20-day avg": f"Shares traded on {d_last} divided by the average daily volume of "
                               f"the previous {HIGH_LOOKBACK} trading days. 2.00 means twice the "
                               "usual volume.",
        "Breakout": f"Yes when the stock closed up on {d_last}, at a {HIGH_LOOKBACK}-day high, on "
                    f"at least {BREAKOUT_VOLUME_X:g}x its usual volume. It flags a move on its "
                    "first day; it does not predict one.",
        "Volume surge": f"Yes when the stock rose {SURGE_PRICE_PCT * 100:g}% or more on {d_last} on "
                        f"at least {SURGE_VOLUME_X:g}x its usual volume, whether or not it is at a "
                        "high. This catches the first strong day of a recovery, which Breakout "
                        "misses when the stock is coming up from a fall.",
        "Size OK": f"Yes if the MTF amount is at least Rs {SWING_MIN_AMOUNT_CR:g} crore. Filter "
                   "this to Yes to hide small positions, whose % changes are not meaningful.",
    }
    _write_sheet(wb, SWING_SHEET, swing,
                 formats={"MTF amount (Rs crore)": FMT_NUM, "MTF pledged shares": FMT_INT,
                          "% of issued shares on margin": "0.000%", "Pledge chg % (3 Day)": FMT_PCT,
                          "Pledge chg % (1 Week)": FMT_PCT, "Close price": FMT_NUM,
                          "Price chg % (3 Day)": FMT_PCT, "Price chg % (1 Week)": FMT_PCT,
                          "Latest close": FMT_NUM, "Latest day chg %": FMT_PCT,
                          "Price chg % (1 Month)": FMT_PCT, "% below 1-month high": FMT_PCT,
                          "Volume x 20-day avg": "0.00"},
                 widths={"Symbol": 15, "Company": 34, "MTF amount (Rs crore)": 14,
                         "MTF pledged shares": 15, "% of issued shares on margin": 15,
                         "Leverage level": 12, "Situation (3 Day)": 22, "Caution": 10,
                         "Size OK": 9, "At 20-day high": 10, "Breakout": 10, "Volume surge": 10,
                         None: 13},
                 freeze_cols=1, header_height=48, formulas=swing_formulas, notes=swing_notes)
    _write_sheet(wb, HISTORY_SHEET, hist, hist_formats, hist_widths, freeze_cols=1,
                 header_height=48, notes=hist_notes)
    rcols = list(report.columns)
    _write_sheet(wb, "MTF_Report", report,
                 formats={rcols[2]: FMT_INT, rcols[3]: FMT_NUM},
                 widths={rcols[0]: 16, rcols[1]: 32, rcols[2]: 24, rcols[3]: 24, rcols[4]: 12},
                 freeze_cols=1, header_height=48)
    wb.close()

    # Overwrite the existing file in place: it stays the same file as far as OneDrive is
    # concerned, so a sharing link to it keeps working.
    locked, final = False, path
    pending = path.with_name(path.stem + PENDING_SUFFIX + path.suffix)
    try:
        shutil.copyfile(tmp, path)
        try:
            pending.unlink(missing_ok=True)
        except OSError:
            pass                                        # the pending copy is open; leave it
        tmp.unlink(missing_ok=True)
    except PermissionError:                             # the master is open in Excel
        locked = True
        try:
            shutil.copyfile(tmp, pending)
            final = pending
            tmp.unlink(missing_ok=True)
        except PermissionError:                         # the pending copy is open as well
            final = config.DATA_DIR / path.name         # keep the new data in the data folder
            shutil.move(str(tmp), str(final))
    return {"path": str(final), "rows": len(master), "date_columns": dates["n_dates"],
            "report_rows": rep.get("rows", 0), "report_mapped": rep.get("mapped", 0),
            "mismatch": rep.get("mismatch", []), "locked": locked,
            "price_date": dates["price"], "mtf_date": dates["mtf"],
            "period_refs": dates["period_refs"], "formulas": formula_text,
            "history_from": dates["oldest"],
            "swing_counts": swing["Situation (3 Day)"].value_counts().to_dict(),
            "caution": int((swing["Caution"] == "Caution").sum()),
            "breakout": int((swing["Breakout"] == "Yes").sum()),
            "surge": int((swing["Volume surge"] == "Yes").sum()),
            "latest_price": swing_dates["price"]}


if __name__ == "__main__":
    res = build_master()
    print(f"Saved {res['path']}")
    print(f"  Master: {res['rows']} stocks, MTF as of {res['mtf_date']}")
    print(f"  MTF_History: {res['date_columns']} daily columns, {res['history_from']} to "
          f"{res['mtf_date']}")
    for label, ref in res["period_refs"].items():
        print(f"    {label}: {res['mtf_date']} versus {ref or 'not enough history'}"
              f"   {res['formulas'][label]}")
    print(f"  Swing_Screen: {res['swing_counts']}")
    print(f"    Caution: {res['caution']} stocks | Breakout on {res['latest_price']}: "
          f"{res['breakout']} stocks | Volume surge: {res['surge']} stocks")
    print(f"  MTF_Report: {res['report_rows']} rows, {res['report_mapped']} on the Master sheet")
    print("  Mapping check: " + ("all Master rows agree with MTF_Report" if not res["mismatch"]
                                 else "DIFFERENCES for " + ", ".join(res["mismatch"][:20])))
    if res["locked"]:
        print(f"NOTE: {MASTER_NAME} is open in Excel, so the new data was saved under the "
              "name above. Close Excel and run again.")
