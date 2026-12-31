"""Who the client in a bulk or block deal is.

NSE's report gives only a name. This puts each name in one of a few groups the Deals page shows under it
and can filter on. Three sources, strongest first:

  1. the company's own insider filings: a client who is on file as a promoter (or director / KMP) of the
     very stock dealt in is that, whatever the name looks like;
  2. behaviour: a client most of whose deals are same-day round trips is a trading firm;
  3. the name itself: "... MUTUAL FUND", "... PTE", "... HUF", "... SECURITIES PRIVATE LIMITED".

The name rules are a reading of the name, not a registry lookup: a private company named like a person
lands under "Individual". The page says so.
"""
from __future__ import annotations

import re

# key -> label, in the order the page's filter lists them
LABELS = {
    "promoter": "Promoter",
    "insider": "Company insider",
    "mf": "Mutual fund",
    "fpi": "Foreign investor",
    "insurance": "Insurance",
    "bank": "Bank",
    "fund": "Fund / PMS",
    "trader": "Same-day trader",
    "broker": "Broker",
    "company": "Company",
    "huf": "HUF",
    "trust": "Trust",
    "person": "Individual",
}

_RULES = [
    ("mf", r"\bMUTUAL FUND\b|\bMF\b|\bASSET MANAGEMENT\b|\bAMC\b"),
    ("insurance", r"\bINSURANCE\b|\bASSURANCE\b|\bLIC OF INDIA\b|\bLIFE INSURANCE CORPORATION\b"),
    ("fpi", r"\bPTE\b|\bMAURITIUS\b|\bSINGAPORE\b|\bCAYMAN\b|\bLUXEMBOURG\b|\bIRELAND\b|\bFPI\b|\bODI\b|\bLLC\b|\bINC\b|\bPLC\b"
            r"|\bLP\b|\bGMBH\b|\bSICAV\b|\bMORGAN STANLEY\b|\bGOLDMAN SACHS\b|\bSOCIETE GENERALE\b"
            r"|\bBNP PARIBAS\b|\bCITIGROUP\b|\bUBS\b|\bNOMURA\b|\bCOPTHALL\b|\bBOFA\b|\bMERRILL LYNCH\b|\bJ\s?P\s?MORGAN\b"
            r"|\bBARCLAYS\b|\bHSBC\b|\bCLSA\b|\bCREDIT SUISSE\b|\bVANGUARD\b|\bBLACKROCK\b|\bISHARES\b|\bFIDELITY\b"
            r"|\bGOVERNMENT PENSION FUND\b|\bABU DHABI\b|\bKUWAIT\b|\bNORGES\b|\bOFFSHORE\b|\bEMERGING MARKETS?\b"),
    ("bank", r"\bBANK\b"),
    ("huf", r"\bHUF\b|\bH U F\b"),
    ("fund", r"\bFUND\b|\bAIF\b|\bPMS\b|\bALTERNATIVE INVESTMENT\b|\bPORTFOLIO MANAGE\w*\b|\bVENTURE CAPITAL\b|\bSCHEME\b"),
    ("trust", r"\bTRUST\b|\bTRUSTEE\b|\bFOUNDATION\b"),
    ("broker", r"\bBROKING\b|\bBROKERS?\b|\bSECURITIES\b|\bSTOCKS?\b|\bSHARES?\b|\bCAPITAL MARKETS?\b|\bFINSOL\b|\bCOMMODIT\w+\b"
               r"|\bEQUIT\w+\b|\bINTERMEDIAR\w+\b|\bFINSERV\b"),
    ("company", r"\bPRIVATE\b|\bLIMITED\b|\bLLP\b|\bCORPORATION\b|\bCORP\b|\bCOMPANY\b|\bENTERPRISES?\b|\bVENTURES?\b|\bHOLDINGS?\b"
                r"|\bINVESTMENTS?\b|\bTRADING\b|\bCONSULTANTS?\b|\bSERVICES\b|\bINDUSTRIES\b|\bFINANCE\b|\bCAPITALS?\b|\bADVISORS?\b"
                r"|\bTRADERS?\b|\bASSOCIATES\b|\bAND CO\b|\bRESEARCH\b|\bSOLUTIONS\b|\bWEALTH\b|\bMARKETS?\b|\bGLOBAL\b|\bEXPORTS?\b"
                r"|\bREALTY\b|\bINFRA\w*\b|\bTECHNOLOG\w+\b|\bAGENC\w+\b|\bPARTNERS?\b|\bGROUP\b|\bFIRM\b"),
]
_RULES = [(k, re.compile(p)) for k, p in _RULES]
_SHORT = {"PVT": "PRIVATE", "LTD": "LIMITED", "P": "PRIVATE", "CO": "COMPANY"}


def norm(name: str | None) -> str:
    """A name in capitals without punctuation, PVT/LTD spelled out, so the rules and the lookups agree."""
    words = re.sub(r"[^A-Z0-9 ]+", " ", (name or "").upper()).split()
    return " ".join(_SHORT.get(w, w) for w in words)


def person_key(name: str | None) -> str:
    """The same name whatever order its words come in ("SHAH ANKITA VISHAL" = "Ankita Vishal Shah")."""
    return " ".join(sorted(norm(name).split()))


def by_name(name: str | None) -> str:
    n = norm(name)
    if not n:
        return ""
    for key, rx in _RULES:
        if rx.search(n):
            return key
    return "person"


# insider-filing categories that make a client a promoter of the stock, and those that make them an insider
def insider_kind(category: str | None) -> str:
    c = (category or "").lower()
    if "promoter" in c:
        return "promoter"
    if any(w in c for w in ("director", "kmp", "key manag", "designated", "employee", "connected")):
        return "insider"
    return ""


def insider_index(trades) -> dict:
    """{(symbol, person_key): 'promoter' | 'insider'} from insider-trade rows; promoter wins."""
    out: dict = {}
    for t in trades:
        k = insider_kind(t.get("category"))
        if not k or not t.get("symbol") or not t.get("person"):
            continue
        key = (t["symbol"], person_key(t["person"]))
        if out.get(key) != "promoter":
            out[key] = k
    return out


# a client is a trading firm when at least this many of its deals are on file and this share of them are
# same-day round trips
TRADER_MIN_DEALS = 6
TRADER_SHARE = 0.5


def trader_set(counts) -> set:
    """counts: (client, round-trip rows, all rows) -> the clients that are trading firms."""
    return {norm(c) for c, rt, n in counts if c and n >= TRADER_MIN_DEALS and rt >= TRADER_SHARE * n}


def who(symbol: str | None, client: str | None, insiders: dict | None = None, traders: set | None = None) -> str:
    if not client:
        return ""
    if insiders:
        k = insiders.get((symbol, person_key(client)))
        if k:
            return k
    kind = by_name(client)
    if kind in ("mf", "insurance", "fpi", "bank"):
        return kind
    if traders and norm(client) in traders:
        return "trader"
    return kind


def round_trip_counts(deals) -> list:
    """(client, round-trip rows, all rows) for a list of deal rows, by the page's own rule: both sides on
    one day in one stock, ending within a quarter of what was traded."""
    net: dict = {}
    for d in deals:
        g = net.setdefault((d.get("date"), d.get("symbol"), d.get("client") or ""), {"BUY": 0.0, "SELL": 0.0, "n": 0})
        if d.get("side") in ("BUY", "SELL"):
            g[d["side"]] += d.get("quantity") or 0
        g["n"] += 1
    per: dict = {}
    for (_, _, client), g in net.items():
        rt = g["BUY"] > 0 and g["SELL"] > 0 and abs(g["BUY"] - g["SELL"]) < 0.25 * (g["BUY"] + g["SELL"])
        p = per.setdefault(client, [0, 0])
        p[1] += g["n"]
        if rt:
            p[0] += g["n"]
    return [(c, rt, n) for c, (rt, n) in per.items()]
