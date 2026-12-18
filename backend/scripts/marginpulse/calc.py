"""Calculations: one row per approved equity for a chosen trade date, with Day / Week /
Month changes measured in trading days actually present in the database."""
import numpy as np
import pandas as pd

from . import config

PERIOD_KEYS = {"Day": "d", "Week": "w", "Month": "m"}


def load_tables(conn) -> dict:
    q = lambda sql: pd.read_sql_query(sql, conn)      # noqa: E731
    t = {
        "coll": q("SELECT * FROM collateral_daily"),
        "mtf": q("SELECT * FROM mtf_daily"),
        "prices": q("SELECT * FROM prices"),
        "pledge": q("SELECT * FROM promoter_pledge ORDER BY isin, first_seen"),
        "issued": q("SELECT * FROM issued_shares ORDER BY isin, as_of"),
        "sec": q("SELECT * FROM securities"),
        "days": q("SELECT * FROM source_days"),
    }
    t["mtf"]["funded_amt_cr"] = t["mtf"]["funded_amt_lakhs"] / 100
    _carry_over_isin_changes(t)
    return t


def _carry_over_isin_changes(t: dict) -> None:
    """When a company gets a new ISIN (same symbol, old ISIN leaves the approved list before
    the new one joins), file its earlier MTF and price history under the new ISIN so the
    series is continuous."""
    c = t["coll"]
    if c.empty:
        return
    span = c.groupby("isin").agg(first=("trade_date", "min"), last=("trade_date", "max"),
                                 symbol=("symbol", "last")).reset_index()
    mapping = {}
    for _, g in span.groupby("symbol"):
        g = g.sort_values("first")
        for (_, old), (_, new) in zip(g.iloc[:-1].iterrows(), g.iloc[1:].iterrows()):
            if old["last"] < new["first"]:
                mapping[old["isin"]] = new["isin"]
    for old in list(mapping):                       # follow chains: A -> B -> C
        while mapping[old] in mapping:
            mapping[old] = mapping[mapping[old]]
    if not mapping:
        return
    for name in ("mtf", "prices"):
        df = t[name]
        df["isin"] = df["isin"].replace(mapping)
        t[name] = df.drop_duplicates(["trade_date", "isin"], keep="last").reset_index(drop=True)
    t["isin_changes"] = mapping


def loaded_days(t: dict, source: str) -> list[str]:
    d = t["days"]
    return sorted(d.loc[d["source"] == source, "trade_date"])


def bse_only_isins(t: dict) -> set[str]:
    """Approved equities that never appear in the NSE bhavcopy (priced from the collateral file)."""
    p = t["prices"]
    return set(p["isin"]) - set(p.loc[p["source"] == "bhavcopy", "isin"])


def _pledge_as_of(t: dict, day: str | None, or_earliest: bool = False) -> pd.DataFrame:
    """Latest pledge figures per ISIN known on `day` (empty if day is None).

    NSE's feed has no history, so for days before our first snapshot nothing is known.
    With or_earliest=True those stocks get their first snapshot instead (used only to
    display levels, which carry their own as-of date; never to compute changes).
    """
    p = t["pledge"]
    if day is None:
        return p.iloc[0:0].set_index("isin")
    known = p[p["first_seen"] <= day].drop_duplicates("isin", keep="last")
    if or_earliest:
        rest = p[~p["isin"].isin(known["isin"])].drop_duplicates("isin", keep="first")
        known = pd.concat([known, rest])
    return known.set_index("isin")


def _issued_as_of(t: dict, day: str | None, or_earliest: bool = False) -> pd.DataFrame:
    """Issued shares per ISIN as known on `day` (same rules as _pledge_as_of)."""
    i = t["issued"]
    if day is None:
        return i.iloc[0:0].set_index("isin")
    known = i[i["as_of"] <= day].drop_duplicates("isin", keep="last")
    if or_earliest:
        rest = i[~i["isin"].isin(known["isin"])].drop_duplicates("isin", keep="first")
        known = pd.concat([known, rest])
    return known.set_index("isin")


def _mtf_on(t: dict, day: str | None, index, bse_only) -> tuple[pd.Series, pd.Series]:
    """(shares, amount in Rs cr) for each ISIN on `day`.

    Blank if the MTF report for that day is not loaded, or the stock is BSE-only.
    Zero if the report is loaded and the stock simply is not in it.
    """
    blank = pd.Series(np.nan, index=index)
    if day is None or day not in loaded_days(t, "mtf"):
        return blank, blank.copy()
    m = t["mtf"][t["mtf"]["trade_date"] == day].set_index("isin")
    qty = m["funded_qty"].reindex(index).fillna(0.0)
    amt = m["funded_amt_cr"].reindex(index).fillna(0.0)
    mask = index.isin(list(bse_only))
    qty[mask] = np.nan
    amt[mask] = np.nan
    return qty, amt


def _pct(new, old):
    old = old.where(old != 0)
    return (new - old) / old * 100


def mtf_day_for(t: dict, day: str) -> str | None:
    """The MTF report to show for `day`: that day's if loaded, else the newest earlier one.

    NSE publishes MTF a day late, so the newest price day usually has no MTF report yet.
    """
    earlier = [d for d in loaded_days(t, "mtf") if d <= day]
    return earlier[-1] if earlier else None


def reference_days(t: dict, day: str) -> dict[str, str | None]:
    """The trading day each period compares against (None if history is too short)."""
    days = loaded_days(t, "prices")
    i = days.index(day) if day in days else -1
    return {name: (days[i - n] if i >= n else None) for name, n in config.PERIODS.items()}


def snapshot(t: dict, day: str, haircut_flag_pp: float = 1.0) -> pd.DataFrame:
    coll = t["coll"]
    cur = coll[coll["trade_date"] == day].set_index("isin")
    if cur.empty:
        return pd.DataFrame()
    idx = cur.index
    bse_only = bse_only_isins(t)
    df = pd.DataFrame(index=idx)
    df["symbol"] = cur["symbol"]
    df["name"] = t["sec"].set_index("isin")["name"].reindex(idx)
    df["haircut_pct"] = cur["haircut_pct"]
    df["valuation_price"] = cur["valuation_price"]
    px = t["prices"]
    df["close"] = px[px["trade_date"] == day].set_index("isin")["close"].reindex(idx)

    issued = _issued_as_of(t, day, or_earliest=True).reindex(idx)
    issued_strict = _issued_as_of(t, day)["shares"].reindex(idx)   # only what was known then
    df["issued_shares"] = issued["shares"]
    df["issued_source"] = issued["source"]
    df["issued_as_of"] = issued["as_of"]

    mtf_day = mtf_day_for(t, day)
    mtf_refs = reference_days(t, mtf_day) if mtf_day else {}
    df["mtf_qty"], df["mtf_amt_cr"] = _mtf_on(t, mtf_day, idx, bse_only)
    df["mtf_as_of"] = mtf_day
    df["mtf_pct_issued"] = df["mtf_qty"] / df["issued_shares"] * 100

    p = _pledge_as_of(t, day, or_earliest=True).reindex(idx)
    strict = _pledge_as_of(t, day).reindex(idx)       # for changes: only what was known then
    df["promoter_shares"] = p["promoter_shares"]
    df["prom_pledged"] = p["pledged_shares"]
    df["prom_pledged_pct_issued"] = df["prom_pledged"] / df["issued_shares"] * 100
    df["prom_pledged_pct_promoter"] = df["prom_pledged"] / df["promoter_shares"].where(
        df["promoter_shares"] > 0) * 100
    df["depo_pledged"] = p["depository_pledged_shares"]
    df["depo_pct_issued"] = df["depo_pledged"] / df["issued_shares"] * 100
    df["shp_date"] = p["shp_date"]
    df["disclosure_date"] = p["disclosure_date"]
    df["pledge_as_of"] = p["first_seen"]

    for name, ref in reference_days(t, day).items():
        k = PERIOD_KEYS[name]
        ref_qty, _ = _mtf_on(t, mtf_refs.get(name), idx, bse_only)   # back from the MTF day
        df[f"{k}_mtf_chg"] = df["mtf_qty"] - ref_qty
        df[f"{k}_mtf_chg_pct"] = _pct(df["mtf_qty"], ref_qty)
        rp = _pledge_as_of(t, ref).reindex(idx)
        df[f"{k}_prom_chg"] = strict["pledged_shares"] - rp["pledged_shares"]
        df[f"{k}_depo_chg"] = strict["depository_pledged_shares"] - rp["depository_pledged_shares"]
        df[f"{k}_depo_chg_pct"] = _pct(strict["depository_pledged_shares"],
                                       rp["depository_pledged_shares"])
        if ref is None:
            ref_close = ref_hair = pd.Series(np.nan, index=idx)
        else:
            ref_close = px[px["trade_date"] == ref].set_index("isin")["close"].reindex(idx)
            ref_hair = coll[coll["trade_date"] == ref].set_index("isin")["haircut_pct"].reindex(idx)
        df[f"{k}_price_chg"] = (df["close"] - ref_close).round(2)
        df[f"{k}_price_chg_pct"] = _pct(df["close"], ref_close)
        ref_issued = _issued_as_of(t, ref)["shares"].reindex(idx)
        df[f"{k}_issued_chg"] = issued_strict - ref_issued
        df[f"{k}_issued_chg_pct"] = _pct(issued_strict, ref_issued)
        df[f"{k}_haircut_chg"] = (df["haircut_pct"] - ref_hair).round(2)

    # flags, versus the previous day that has an approved list
    coll_days = loaded_days(t, "collateral")
    i = coll_days.index(day)
    prev = coll[coll["trade_date"] == coll_days[i - 1]].set_index("isin") if i > 0 else None
    flags = pd.Series([[] for _ in idx], index=idx)

    def add(mask, label):
        for isin in idx[np.asarray(mask, dtype=bool)]:
            flags[isin].append(label)

    if prev is not None:
        is_new = ~idx.isin(prev.index)
        prev_symbols = set(prev.loc[~prev.index.isin(idx), "symbol"])
        isin_changed = is_new & df["symbol"].isin(prev_symbols).to_numpy()
        add(is_new & ~isin_changed, "Newly added")
        add(isin_changed, "ISIN changed")
        chg = (df["haircut_pct"] - prev["haircut_pct"].reindex(idx)).to_numpy()
        add(chg >= haircut_flag_pp, "Haircut raised")
        add(chg <= -haircut_flag_pp, "Haircut cut")
    add(df["haircut_pct"] >= 100, "Haircut 100%")
    add(idx.isin(list(bse_only)), "BSE only")
    df["flags"] = flags.map(", ".join)
    return df.reset_index().sort_values("symbol").reset_index(drop=True)


def alerts(t: dict, day: str, n_days: int = 1, haircut_pp: float = 1.0,
           include_promoter: bool = True) -> pd.DataFrame:
    """Events over the last `n_days` trading days up to `day`, newest first."""
    coll, sec = t["coll"], t["sec"].set_index("isin")
    coll_days = [d for d in loaded_days(t, "collateral") if d <= day]
    symbols = coll.sort_values("trade_date").drop_duplicates("isin", keep="last").set_index(
        "isin")["symbol"].to_dict()
    out = []
    for i in range(max(1, len(coll_days) - n_days), len(coll_days)):
        d, pd_ = coll_days[i], coll_days[i - 1]
        cur = coll[coll["trade_date"] == d].set_index("isin")
        prev = coll[coll["trade_date"] == pd_].set_index("isin")
        added, removed = cur[~cur.index.isin(prev.index)], prev[~prev.index.isin(cur.index)]
        swapped = set(added["symbol"]) & set(removed["symbol"])
        for isin, r in added.iterrows():
            if r["symbol"] in swapped:
                old = removed[removed["symbol"] == r["symbol"]].index[0]
                out.append((d, r["symbol"], "ISIN changed", f"{old} to {isin}"))
            else:
                out.append((d, r["symbol"], "Added to approved list",
                            f"haircut {r['haircut_pct']:.2f}%"))
        for isin, r in removed.iterrows():
            if r["symbol"] not in swapped:
                out.append((d, r["symbol"], "Removed from approved list",
                            f"last haircut {r['haircut_pct']:.2f}%"))
        both = cur.join(prev["haircut_pct"].rename("old"), how="inner")
        both["chg"] = both["haircut_pct"] - both["old"]
        for isin, r in both[both["chg"].abs() >= haircut_pp].iterrows():
            kind = "Haircut raised" if r["chg"] > 0 else "Haircut cut"
            if r["haircut_pct"] >= 100 > r["old"]:
                kind = "Haircut raised to 100%"
            out.append((d, r["symbol"], kind,
                        f"{r['old']:.2f}% to {r['haircut_pct']:.2f}% ({r['chg']:+.2f} points)"))

    # pledge figures that changed in NSE's feed (the first snapshot is not a change)
    p = t["pledge"]
    if len(coll_days) and len(p):
        start = coll_days[max(0, len(coll_days) - n_days - 1)] if len(coll_days) > n_days else ""
        prev_row = p.groupby("isin").shift(1)
        changed = p[(p["first_seen"] > start) & (p["first_seen"] <= day)
                    & prev_row["first_seen"].notna()]
        fmt = lambda v: "n/a" if pd.isna(v) else f"{int(v):,}"       # noqa: E731
        for j, r in changed.iterrows():
            o = prev_row.loc[j]
            bits = []
            if r["pledged_shares"] != o["pledged_shares"]:
                bits.append(f"promoter pledged {fmt(o['pledged_shares'])} to "
                            f"{fmt(r['pledged_shares'])}")
            if r["depository_pledged_shares"] != o["depository_pledged_shares"]:
                bits.append(f"total pledged in depository {fmt(o['depository_pledged_shares'])} "
                            f"to {fmt(r['depository_pledged_shares'])}")
            if r["disclosure_date"] != o["disclosure_date"] and r["disclosure_date"]:
                bits.append(f"new company disclosure dated {r['disclosure_date']}")
            if r["shp_date"] != o["shp_date"] and r["shp_date"]:
                bits.append(f"new shareholding quarter {r['shp_date']}")
            if r["issued_shares"] != o["issued_shares"]:
                bits.append(f"issued shares {fmt(o['issued_shares'])} to {fmt(r['issued_shares'])}")
            symbol = symbols.get(r["isin"]) or sec["symbol"].get(r["isin"], r["isin"])
            kind = ("Promoter pledge changed" if r["pledged_shares"] != o["pledged_shares"]
                    else "Pledge data updated")
            if not include_promoter:
                bits = [b for b in bits if b.startswith(("total pledged", "issued shares"))]
                if not bits or r["isin"] not in symbols:
                    continue
                kind = ("Issued shares changed" if r["issued_shares"] != o["issued_shares"]
                        else "Depository pledge changed")
            out.append((r["first_seen"], symbol, kind, "; ".join(bits)))
    df = pd.DataFrame(out, columns=["date", "symbol", "alert", "detail"])
    return df.sort_values(["date", "alert", "symbol"], ascending=[False, True, True]
                          ).reset_index(drop=True)


def history(t: dict, isin: str) -> pd.DataFrame:
    """Day-by-day history of one stock, oldest first."""
    days = loaded_days(t, "prices")
    df = pd.DataFrame({"trade_date": days}).set_index("trade_date")
    one = lambda name: t[name][t[name]["isin"] == isin].set_index("trade_date")   # noqa: E731
    df["close"] = one("prices")["close"]
    df["haircut_pct"] = one("coll")["haircut_pct"]
    df["on_list"] = df["haircut_pct"].notna()
    m = one("mtf")
    mtf_days = set(loaded_days(t, "mtf"))
    loaded = df.index.isin(list(mtf_days))
    bse = isin in bse_only_isins(t)
    df["mtf_qty"] = m["funded_qty"].reindex(df.index)
    df["mtf_amt_cr"] = m["funded_amt_cr"].reindex(df.index)
    if not bse:
        df.loc[loaded & df["mtf_qty"].isna(), ["mtf_qty", "mtf_amt_cr"]] = 0
    p = t["pledge"][t["pledge"]["isin"] == isin]
    for col, src in (("prom_pledged", "pledged_shares"),
                     ("depo_pledged", "depository_pledged_shares")):
        df[col] = [p.loc[p["first_seen"] <= d, src].iloc[-1]
                   if (p["first_seen"] <= d).any() else np.nan for d in df.index]
    df["pledge_known"] = df["prom_pledged"].notna() | df["depo_pledged"].notna()
    iss = t["issued"][t["issued"]["isin"] == isin]
    df["issued_shares"] = [iss.loc[iss["as_of"] <= d, "shares"].iloc[-1]
                           if (iss["as_of"] <= d).any() else np.nan for d in df.index]
    df["issued_chg"] = df["issued_shares"].diff()
    df["price_chg"] = df["close"].diff().round(2)
    df["mtf_chg"] = df["mtf_qty"].diff()
    df["mtf_chg_pct"] = _pct(df["mtf_qty"], df["mtf_qty"].shift(1))
    df["price_chg_pct"] = _pct(df["close"], df["close"].shift(1))
    df["haircut_chg"] = df["haircut_pct"].diff().round(2)
    return df.reset_index()


def equity_counts(t: dict) -> pd.DataFrame:
    d = t["days"]
    c = d[d["source"] == "collateral"].sort_values("trade_date")[
        ["trade_date", "row_count", "note"]].reset_index(drop=True)
    c["change_pct"] = c["row_count"].pct_change() * 100
    return c
