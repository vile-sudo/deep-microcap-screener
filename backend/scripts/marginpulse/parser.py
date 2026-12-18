"""Parsers for every NSE file the tracker uses.

All parsers locate things by content (not by line number) because NSE's layouts
shift slightly from day to day, and all of them apply the equities-only rule.
"""
import csv
import io
import re
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime


class ParseError(Exception):
    pass


# ---------------------------------------------------------------------------
# Equities-only rule (used by every loader)
# ---------------------------------------------------------------------------
def is_equity_isin(isin: str) -> bool:
    """Company shares have ISINs starting INE. INF = ETFs / fund units, IN00 = gold bonds."""
    return (isin or "").upper().startswith("INE")


def _num(text: str) -> float:
    cleaned = text.replace(",", "").replace(" ", "").strip()
    if cleaned in ("", "-"):
        raise ValueError("blank number")
    return float(cleaned)


def _cells(line: str) -> list[str]:
    try:
        cells = next(csv.reader([line]))
    except (csv.Error, StopIteration):
        return []
    cells = [c.strip() for c in cells]
    while cells and cells[-1] == "":
        cells.pop()
    return cells


def read_single_csv_from_zip(data: bytes) -> str:
    """Return the text of the (first) CSV inside a zip. The inner name varies."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith(".csv")]
            if not names:
                raise ParseError("Zip file contains no CSV")
            raw = zf.read(names[0])
    except zipfile.BadZipFile as exc:
        raise ParseError(f"Not a valid zip file: {exc}") from exc
    return decode(raw)


def decode(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


# ---------------------------------------------------------------------------
# NSE Clearing approved-collateral list: APPSEC_COLLVAL_DDMMYYYY.csv
# No header. Columns: serial no, symbol, ISIN, valuation price, haircut %.
# ---------------------------------------------------------------------------
@dataclass
class CollateralRow:
    symbol: str
    isin: str
    valuation_price: float
    haircut_pct: float


@dataclass
class CollateralFile:
    rows: list[CollateralRow]                  # equities only
    discarded: dict[str, int]                  # e.g. {"INF": 120, "IN00": 44}
    total_rows: int
    warnings: list[str] = field(default_factory=list)


def parse_collateral_csv(text: str) -> CollateralFile:
    if "<html" in text[:500].lower():
        raise ParseError("Collateral file is an HTML page, not data")
    kept: dict[str, CollateralRow] = {}
    discarded: dict[str, int] = {}
    warnings: list[str] = []
    total = bad = 0
    for line in text.lstrip("﻿").splitlines():
        cells = _cells(line)
        if not cells:
            continue
        if len(cells) < 5 or not cells[0].isdigit():
            bad += 1                                   # a header or junk line, if ever added
            continue
        symbol, isin = cells[1].upper(), cells[2].upper()
        try:
            price, haircut = _num(cells[3]), _num(cells[4])
        except ValueError:
            bad += 1
            continue
        total += 1
        if not is_equity_isin(isin):
            kind = ("INF" if isin.startswith("INF") else
                    "IN00" if isin.startswith("IN00") else "other")
            discarded[kind] = discarded.get(kind, 0) + 1
            continue
        if isin in kept:
            warnings.append(f"Duplicate ISIN {isin} ({symbol}); kept the last row")
        kept[isin] = CollateralRow(symbol, isin, price, haircut)
    if bad:
        warnings.append(f"{bad} unreadable line(s) skipped")
    if total == 0:
        raise ParseError("Collateral file has no data rows")
    if not kept:
        raise ParseError("Collateral file has no equity (INE) rows")
    return CollateralFile(list(kept.values()), discarded, total, warnings)


# ---------------------------------------------------------------------------
# NSE Margin Trading (MTF) report
# ---------------------------------------------------------------------------
@dataclass
class StockRow:
    symbol: str
    name: str
    funded_qty: int
    funded_amt_lakhs: float


@dataclass
class MTFReport:
    trade_date: date
    provisional: bool
    opening_lakhs: float        # 1. outstanding at the beginning of the day
    fresh_lakhs: float          # 2. fresh exposure taken during the day
    liquidated_lakhs: float     # 3. exposure liquidated during the day
    closing_lakhs: float        # 4. net outstanding at the end of the day
    rows: list[StockRow]
    warnings: list[str] = field(default_factory=list)

    @property
    def stocks_total_lakhs(self) -> float:
        return round(sum(r.funded_amt_lakhs for r in self.rows), 2)

    @property
    def sum_diff_pct(self) -> float:
        """Sum of stock amounts versus summary row 4, in percent."""
        if not self.closing_lakhs:
            return 0.0
        return (self.stocks_total_lakhs - self.closing_lakhs) / self.closing_lakhs * 100


_DATE_RE = re.compile(r"(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{4})")


def parse_mtf_csv(text: str) -> MTFReport:
    lines = text.lstrip("﻿").splitlines()

    # When NSE revises a day for late member submissions it republishes the file with two
    # tables side by side: the figures as first reported on the left, the revised ones on
    # the right (and the summary rows shifted one column). `off` is where the last table
    # starts; 0 in the ordinary one-table file. The revised figures are the ones read.
    header_idx, off = None, 0
    for i, line in enumerate(lines):
        cells = _cells(line)
        if cells and cells[0].lower() == "symbol" and len(cells) >= 4:
            header_idx = i
            off = max(j for j, c in enumerate(cells) if c.lower() == "symbol")
            break
    if header_idx is None:
        raise ParseError("Could not find the 'Symbol,Name,...' header row")

    top = lines[:header_idx]

    trade_date = None
    for line in top:
        m = _DATE_RE.search(line)
        if m:
            try:
                trade_date = datetime.strptime(
                    f"{m.group(1)}-{m.group(2).title()}-{m.group(3)}", "%d-%b-%Y").date()
            except ValueError:
                continue
            break
    if trade_date is None:
        raise ParseError("Could not find the reporting date in the top of the file")

    provisional = any("provisional" in line.lower() for line in top)

    summary: dict[int, float] = {}
    for line in top:
        cells = _cells(line)
        if len(cells) >= 3 and cells[0] in ("1", "2", "3", "4"):
            try:
                summary[int(cells[0])] = _num(cells[-1])
            except ValueError:
                pass
        elif off:                                     # side-by-side file: number, text, value
            for j, c in enumerate(cells[:-2]):        # a later (revised) match replaces an earlier one
                if c in ("1", "2", "3", "4"):
                    try:
                        summary[int(c)] = _num(cells[j + 2])
                    except ValueError:
                        pass
    missing = [n for n in (1, 2, 3, 4) if n not in summary]
    if missing:
        raise ParseError(f"Market summary rows missing: {missing}")

    rows: dict[str, StockRow] = {}
    warnings: list[str] = []
    skipped = 0
    for line in lines[header_idx + 1:]:
        cells = _cells(line)
        if not cells:
            continue                                  # blank line
        if cells[0].startswith("*") or cells[0].lower().startswith("note"):
            continue                                  # footnote
        if off:
            cells = cells[off:]                       # the revised table only
            if not cells or not cells[0]:
                continue                              # this line has a stock on the left only
        if len(cells) < 4:
            skipped += 1
            continue
        symbol = cells[0].upper()
        try:
            qty = int(round(_num(cells[-2])))
            amt = _num(cells[-1])
        except ValueError:
            skipped += 1
            continue
        name = ",".join(cells[1:-2]).strip()          # tolerate commas in names
        if symbol in rows:
            warnings.append(f"Duplicate symbol {symbol}; kept the last row")
        rows[symbol] = StockRow(symbol, name, qty, amt)
    if skipped:
        warnings.append(f"{skipped} unreadable line(s) skipped below the stock table")
    if not rows:
        raise ParseError("No stock rows found below the header")

    return MTFReport(trade_date, provisional, summary[1], summary[2], summary[3],
                     summary[4], list(rows.values()), warnings)


def parse_mtf_zip(data: bytes) -> MTFReport:
    return parse_mtf_csv(read_single_csv_from_zip(data))


# ---------------------------------------------------------------------------
# NSE CM bhavcopy (closing prices), keyed by ISIN
# ---------------------------------------------------------------------------
_SERIES_PRIORITY = ["EQ", "BE", "BZ"]


@dataclass
class BhavRow:
    isin: str
    symbol: str
    series: str
    close: float
    volume: float = 0.0          # shares traded that day (TtlTradgVol)


def parse_bhavcopy_csv(text: str) -> dict[str, BhavRow]:
    """Equity-series rows (EQ, BE, BZ) that have an equity ISIN, keyed by ISIN.

    ETFs also trade in the EQ series, so rows whose ISIN does not start with "INE"
    are dropped here too.
    """
    reader = csv.DictReader(io.StringIO(text.lstrip("﻿")))
    if not reader.fieldnames:
        raise ParseError("Bhavcopy is empty")
    cols = {c.strip(): c for c in reader.fieldnames}
    need = ("TckrSymb", "SctySrs", "ClsPric", "ISIN")
    if any(c not in cols for c in need):
        raise ParseError(f"Bhavcopy columns changed; expected {need}, got {reader.fieldnames[:12]}")
    rank = {s: i for i, s in enumerate(_SERIES_PRIORITY)}
    best: dict[str, BhavRow] = {}
    for row in reader:
        series = (row[cols["SctySrs"]] or "").strip().upper()
        isin = (row[cols["ISIN"]] or "").strip().upper()
        if series not in rank or not is_equity_isin(isin):
            continue
        symbol = (row[cols["TckrSymb"]] or "").strip().upper()
        try:
            close = float(row[cols["ClsPric"]])
        except (TypeError, ValueError):
            continue
        try:
            volume = float(row[cols["TtlTradgVol"]]) if "TtlTradgVol" in cols else 0.0
        except (TypeError, ValueError):
            volume = 0.0
        if symbol and close > 0 and (isin not in best or rank[series] < rank[best[isin].series]):
            best[isin] = BhavRow(isin, symbol, series, close, volume)
    return best


def parse_bhavcopy_zip(data: bytes) -> dict[str, BhavRow]:
    return parse_bhavcopy_csv(read_single_csv_from_zip(data))


# ---------------------------------------------------------------------------
# NSE listed-companies file (EQUITY_L.csv): company name <-> symbol <-> ISIN
# ---------------------------------------------------------------------------
def normalise_name(name: str) -> str:
    s = (name or "").lower().replace("&", "and")
    s = re.sub(r"\blimited\b", "ltd", s)
    return re.sub(r"[^a-z0-9]", "", s)


@dataclass
class Listing:
    isin: str
    symbol: str
    name: str


def parse_listing_csv(text: str) -> list[Listing]:
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    header = [h.strip().upper() for h in next(reader, [])]
    try:
        i_sym, i_name, i_isin = (header.index("SYMBOL"), header.index("NAME OF COMPANY"),
                                 header.index("ISIN NUMBER"))
    except ValueError:
        raise ParseError(f"Listing file columns changed: {header[:8]}") from None
    out = []
    for row in reader:
        if len(row) <= max(i_sym, i_name, i_isin):
            continue
        isin = row[i_isin].strip().upper()
        if is_equity_isin(isin):
            out.append(Listing(isin, row[i_sym].strip().upper(), row[i_name].strip()))
    if not out:
        raise ParseError("Listing file has no rows")
    return out


# ---------------------------------------------------------------------------
# NSE "pledged data" feed (corporate filings)
# ---------------------------------------------------------------------------
@dataclass
class PledgeRow:
    company_name: str
    issued_shares: int | None
    promoter_shares: int | None            # total promoter holding
    promoter_pct: float | None             # promoter holding as % of issued
    pledged_shares: int | None             # promoter shares pledged / encumbered
    pledged_pct_of_promoter: float | None
    pledged_pct_of_total: float | None
    depository_pledged_shares: int | None  # all shares pledged in the depository (any holder)
    depository_pledged_pct: float | None
    shp_date: str | None                   # shareholding-pattern quarter the figures refer to
    disclosure_date: str | None            # date of the company's own pledge disclosure, if any
    feed_date: str | None                  # NSE's timestamp on the feed row


def _opt_num(value, as_int: bool = False):
    try:
        x = float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return None
    return int(round(x)) if as_int else x


def _opt_date(value, formats) -> str | None:
    """formats: (strptime format, number of leading characters to read) pairs."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    for fmt, length in formats:
        try:
            return datetime.strptime(text[:length], fmt).date().isoformat()
        except ValueError:
            continue
    return None


_DMY_MON = ("%d-%b-%Y", 11)     # 30-Nov-2026
_DMY_NUM = ("%d-%m-%Y", 10)     # 12-07-2017


def parse_pledge_json(payload) -> list[PledgeRow]:
    """One row per company (the first row wins if NSE repeats a company)."""
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, list) or not data:
        raise ParseError("Pledge feed has no 'data' rows")
    need = ("comName", "totIssuedShares", "totPromoterHolding", "totPromoterShares",
            "numSharesPledged")
    if any(k not in data[0] for k in need):
        raise ParseError(f"Pledge feed fields changed; got {sorted(data[0])[:12]}")
    seen: dict[str, PledgeRow] = {}
    for r in data:
        name = (r.get("comName") or "").strip()
        key = normalise_name(name)
        if not key or key in seen:
            continue
        seen[key] = PledgeRow(
            company_name=name,
            issued_shares=_opt_num(r.get("totIssuedShares"), True),
            promoter_shares=_opt_num(r.get("totPromoterHolding"), True),
            promoter_pct=_opt_num(r.get("percPromoterHolding")),
            pledged_shares=_opt_num(r.get("totPromoterShares"), True),
            pledged_pct_of_promoter=_opt_num(r.get("percPromoterShares")),
            pledged_pct_of_total=_opt_num(r.get("percTotShares")),
            depository_pledged_shares=_opt_num(r.get("numSharesPledged"), True),
            depository_pledged_pct=_opt_num(r.get("percSharesPledged")),
            shp_date=_opt_date(r.get("shp"), (_DMY_MON,)),
            disclosure_date=_opt_date(r.get("compBroadcastDate"), (_DMY_NUM, _DMY_MON)),
            feed_date=_opt_date(r.get("broadcastDt"), (_DMY_MON,)),
        )
    return list(seen.values())
