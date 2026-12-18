"""
Headlines about one board company, for its company page.

Nothing is fetched here. Two things already on disk hold company headlines:

  movers day files   when a stock moves 4%+ the movers scan looks up why, and keeps the headlines it
                     found (data/movers/<day>.json, `why.evidence` of tier "news"). Matched by NSE symbol.
  News Channel days  the country/sector feed (data/news_channel/archive/<day>.json). Most of it is macro
                     news, but some headlines name a board company outright. Matched on the company's
                     name appearing in the title as a whole phrase.

Name matching is deliberately strict, because a loose one is worse than none: "Solar Industries India"
cut down to "solar" would claim every solar headline. So only the legal suffix is dropped ("Ltd",
"Limited"), and a one-word name has to be long enough not to be an everyday word.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

from . import news_channel as nc
from .config import BASE_DIR

MOVERS_DIR = Path(os.environ.get("MOVERS_DIR") or BASE_DIR / "data" / "movers")
COMPANIES_RAW = BASE_DIR / "data" / "companies_raw.json"
MIN_ONE_WORD = 7             # "Wanbury" is a name; "Mazda", "Solar" or "Empire" alone are not safe to match
MAX_ITEMS = 40

_LEGAL = re.compile(r"\b(ltd|limited|pvt|private)\b\.?", re.I)
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _norm(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", (text or "").lower()).split())


def name_phrase(name: str) -> str | None:
    """The words a headline has to contain to count as naming this company, or None when the name is too
    plain to match safely."""
    phrase = _norm(_LEGAL.sub(" ", name or ""))
    words = phrase.split()
    if len(words) >= 2 or (len(words) == 1 and len(phrase) >= MIN_ONE_WORD):
        return phrase
    return None


# ---------------------------------------------------------------- movers
_movers: dict[str, tuple[float, dict]] = {}      # path -> (mtime, {symbol: [items]})


def _movers_day(path: Path) -> dict:
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return {}
    hit = _movers.get(str(path))
    if hit and hit[0] == mtime:
        return hit[1]
    out: dict[str, list] = {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    day = data.get("trade_date") or path.stem
    for m in data.get("moves") or []:
        sym = str(m.get("symbol") or "").upper()
        for e in ((m.get("why") or {}).get("evidence") or []):
            if e.get("tier") == "news" and e.get("detail") and sym:
                out.setdefault(sym, []).append({"date": day, "title": e["detail"], "url": e.get("url") or "",
                                                "source": e.get("source") or "", "kind": e.get("kind") or "",
                                                "move": m.get("pct_change")})
    _movers[str(path)] = (mtime, out)
    return out


# ---------------------------------------------------------------- news channel
_names: dict = {"mtime": None, "by_phrase": {}, "regex": None}
_channel: dict[str, tuple[float, float, dict]] = {}     # path -> (mtime, names mtime, {code: [items]})


def _name_index() -> tuple[float | None, dict, re.Pattern | None]:
    try:
        mtime = COMPANIES_RAW.stat().st_mtime
    except OSError:
        mtime = None
    if _names["mtime"] != mtime or _names["regex"] is None:
        by_phrase: dict[str, list[str]] = {}
        try:
            records = json.loads(COMPANIES_RAW.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            records = []
        for rec in records:
            phrase = name_phrase(rec.get("name") or "")
            if phrase and rec.get("code"):
                by_phrase.setdefault(phrase, []).append(rec["code"])
        # longest first, so "premier explosives" wins over a shorter name that starts the same way
        alts = "|".join(re.escape(p) for p in sorted(by_phrase, key=len, reverse=True))
        _names.update(mtime=mtime, by_phrase=by_phrase,
                      regex=re.compile(rf"(?<![a-z0-9])(?:{alts})(?![a-z0-9])") if alts else None)
    return _names["mtime"], _names["by_phrase"], _names["regex"]


def match_items(items: list[dict], by_phrase: dict, regex: re.Pattern | None) -> dict:
    """{board code: [headline]} for the News Channel items whose title names a board company."""
    out: dict[str, list] = {}
    if regex is None:
        return out
    for it in items:
        title = it.get("title") or ""
        for phrase in set(regex.findall(_norm(title))):
            for code in by_phrase.get(phrase, ()):
                out.setdefault(code, []).append({"date": nc.ist_day(it.get("published") or ""), "title": title,
                                                 "url": it.get("link") or "", "source": it.get("source") or "",
                                                 "kind": "", "move": None})
    return out


def _channel_day(path: Path) -> dict:
    names_mtime, by_phrase, regex = _name_index()
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return {}
    hit = _channel.get(str(path))
    if hit and hit[0] == mtime and hit[1] == names_mtime:
        return hit[2]
    try:
        items = json.loads(path.read_text(encoding="utf-8")).get("items") or []
    except (OSError, ValueError):
        return {}
    out = match_items(items, by_phrase, regex)
    _channel[str(path)] = (mtime, names_mtime, out)
    return out


# ---------------------------------------------------------------- one company
def for_company(code: str | None, symbol: str | None, limit: int = MAX_ITEMS) -> list[dict]:
    """Newest first, one row per headline (the same story often reaches us from several sites and days)."""
    found: list[dict] = []
    if symbol:
        for path in MOVERS_DIR.glob("*.json"):
            if _DAY.match(path.stem):
                found += _movers_day(path).get(symbol.upper(), [])
    if code:
        for path in nc.ARCHIVE_DIR.glob("*.json"):
            if _DAY.match(path.stem):
                found += _channel_day(path).get(code, [])
    found.sort(key=lambda x: x.get("date") or "")           # oldest first: keep the day a story first appeared
    seen, out = set(), []
    for it in found:
        key = _norm(it["title"])[:70]
        if key and key not in seen:
            seen.add(key)
            out.append(it)
    out.sort(key=lambda x: x.get("date") or "", reverse=True)
    return out[:limit]
