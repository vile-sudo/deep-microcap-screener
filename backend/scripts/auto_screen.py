"""
Daily auto-screen: find listed companies that pass the board's own rules and
add the best of them to the dashboard, marked "Auto-added".

    cd backend
    python scripts/auto_screen.py                 # screen and add (defaults below)
    python scripts/auto_screen.py --dry-run       # screen, print, write nothing
    python scripts/auto_screen.py --max-add 10 --budget 400

Runs in .github/workflows/daily.yml every night, before the charts are
rebuilt, so a company added today gets its chart and Market view stage today.

All the thresholds and keyword lists below are defaults only. The live
values -- editable on the dashboard, account menu -> Admin -> Logic Gates,
with no code change or deploy -- are fetched from /api/meta/logic-gates at
the start of every run (see load_gates() / apply_gates()) and override these.

Where candidates come from
--------------------------
BSE's active-scrip list (which carries market cap) narrowed to the board's
size band, plus NSE's main-board and SME lists for listings BSE doesn't have,
minus anything already on the board, already ruled out in the discovery
queue, or checked here in the last RECHECK_DAYS (EARLY_RECHECK_DAYS for a
check that could not judge the company: a failed fetch, or a new listing
screener.in had no page or sector for yet). New listings go first, then
the names checked longest ago. Finance, realty, hospitality, media, software
and known legacy/PSU-brand names (LEGACY_BRAND) are skipped by name before
any page is fetched.

The rules (the board's own, applied to screener.in's public company page)
-------------------------------------------------------------------------
A candidate is added if it clears ANY ONE of five, independent of the
others -- the whole point is to catch a company financials alone would
never surface. Two things every path still needs, neither skippable, because
neither is a quality bar the way the fundamentals gates below are --
they're what "hidden" actually means:
  - a sector that maps onto one of the board's themes (theme_for()) -- is
    this the right kind of business for this board at all;
  - known_to_public() and LEGACY_BRAND both clear -- shareholder count under
    the tier limit, and not a name on the hand-kept legacy/PSU list. A
    company many people already hold, or a famous old name whatever its
    current holder count (HMT Ltd: 1.6% ROCE, a real "first_mover" moat
    match, and a shareholder base thinned out by decades of decline --
    still not hidden by any reasonable meaning of the word), fails here
    regardless of which of the five below it would otherwise clear.

1. Moat evidence -- the company describing itself, first in its "About" and
   "Key Points" text on screener.in and, when that says nothing, in its
   latest annual report (the public BSE / NSE filing screener links to).
   Only sentences that are about the company count ("the Company", "we",
   "our", its name) -- "India's defence indigenisation" in an industry
   overview is not evidence. At least one of:
     import substitution                 ("import substitute", "replace imports",
                                          "indigenously developed", "indigenised")
     India's leading / largest maker     ("India's largest manufacturer of ...")
     a stated India market share         ("35% market share", "market share of about 40%")
     only / one of few Indian makers     ("only manufacturer in India", "among the few ...")
     first / pioneer in India            ("first company in India to ...", "pioneer in ...")
     backward integration                ("backward integrated", "backward integration into ...",
                                          "vertically integrated", "integrated manufacturing facility")
     a niche segment WITH a qualification (the company calls its segment "niche", plus RDSO,
                                           DRDO, ISRO, USFDA, EU-GMP, NABL, AS9100, ASME...)
2. Management guidance above GUIDANCE_OVER_PCT (15%) -- a self-referencing,
   forward-looking growth statement in the annual report (see find_guidance()).
3. PAT turnaround -- the latest reported period profitable after a loss in
   one of the PAT_LOOKBACK periods before it (see pat_turnaround()).
4. Capacity utilisation guidance -- a self-referencing statement that
   capacity utilisation will rise, tied to a named near-term period ("from
   the next quarter", "from Q3 FY27", "going forward") -- an operating-
   leverage inflection still to come, not one already reported (see
   find_capacity_util()). "Utilisation should improve" with no timeframe
   does not count; neither does a capacity EXPANSION on its own.
5. Product-mix pivot -- a self-referencing statement describing a strategic
   move (diversifying, foraying, pivoting, a new product/business line)
   explicitly tied to a shift in market or industry demand, not routine
   capacity addition on the same product (see find_product_pivot()).

None of that requires the fundamentals gates below to pass -- financials are
deliberately not a blocker for a company that clears one of the five above;
this is a "find it despite the numbers" screen, not a quality floor. A
candidate that clears one of the five above ONLY because of it, having
failed a fundamentals gate, is added anyway, with exactly which gate it
failed recorded (gate_failures) for the same honest "added on request, gates
it does not clear" disclosure a manually-added company gets.

Fundamentals gates -- still computed and still recorded (gate_failures), but
no longer required to pass:
  market cap  Rs 120-10,000 cr  (Rs 7,500 cr for Tier 1) -- micro and small cap
  promoter    >= 40%
  public      <= 60%
  ROCE        >= 12%
  ROE         > 5%
  Tier 1 = FII + DII >= 1%; Tier 2 = less (allowed, penalised)
(Shareholder count moved out of this list into known_to_public() above --
it's a hidden-ness check, not a quality one, so unlike these it's never
skippable.)
Score out of 100 on the board's six pillars, from the page's numbers and the
evidence found (see score() below), minus the board's penalties -- used only
to rank passes against each other, same as before.

What gets added
---------------
The highest-scoring passes, at most --max-add a day (default 10). Some days
fewer than five pass -- the rules are not loosened to hit a number. Each
record says plainly that it was auto-screened: the numbers are screener.in's,
the moat text is the company describing itself (claim_grade
"company-stated"), and nobody has researched it yet.

Note the real cost of this: checking guidance and PAT turnaround needs the
annual report (moat_evidence()'s PDF fetch), which used to be skipped
outright for anything failing the gates. Every candidate that clears the
market-cap pre-filter and has a mapped theme now gets that fetch, not just
the ones that already passed every gate -- more PDF downloads per run,
against the same --budget ceiling.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BACKEND = Path(__file__).resolve().parent.parent
ROOT = BACKEND.parent
COMPANIES = BACKEND / "data" / "companies_raw.json"
QUEUE = ROOT / "automation" / "data" / "candidates-queue.json"
STATE = ROOT / "automation" / "data" / "auto-screen.json"
GATES_DEFAULTS_FILE = BACKEND / "data" / "logic_gates_defaults.json"
DASHBOARD_URL = os.environ.get("DASHBOARD_URL", "https://deep-microcap-screener.onrender.com")

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; personal-research-screener/1.0; research script, not a bulk crawler)"}
EXCHANGE_HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
                    "Referer": "https://www.bseindia.com/", "Origin": "https://www.bseindia.com", "Accept": "application/json,text/csv,*/*"}
DELAY = 2.0
RECHECK_DAYS = 90
# A verdict that says "could not judge yet", not "judged and rejected": screener.in had no page or no
# sector for a company in its first days of listing (Tieramet, checked on its listing day), or the fetch
# failed. Those are looked at again after a week instead of a quarter.
EARLY_RECHECK_DAYS = 7
NEW_LISTING_DAYS = 180

# Defaults below; overridden at startup by load_gates() from the dashboard's
# /api/meta/logic-gates (Logic Gates, in the account menu's Admin section),
# so an admin's edit there takes effect on the next run with no code change.
CAP_MIN, CAP_MAX_T1, CAP_MAX_T2 = 120, 7500, 10000
PROMOTER_MIN, PUBLIC_MAX, ROCE_MIN, ROE_MIN = 40, 60, 12, 5
INST_TIER1_MIN = 1
HOLDERS_MAX_T1, HOLDERS_MAX_T2 = 25000, 40000
# The small & mid cap tier: a company too widely held to be "hidden" is still added, marked
# segment "smid", when it is under these two limits AND states a moat. Kept apart from the
# hidden board on the dashboard (a filter and a label), never mixed into it unmarked.
SMID_CAP_MAX, SMID_HOLDERS_MAX = 35000, 300000
PE_OVERHANG_MIN, CWIP_OVERHANG_MIN, CWIP_HEAVY_MIN = 40, 15, 25
GUIDANCE_OVER_PCT, PAT_LOOKBACK, PE_PENALTY_MIN = 15, 3, 60
# Checked against PC Jeweller's own screener.in numbers (Mar 2024-26: borrowings Rs 4,150cr ->
# Rs 1,166cr, a 72% fall, net profit -649cr -> 575cr -> 711cr): a genuine CDR-driven deleveraging
# clears this by a wide margin, while ordinary working-capital borrowing swings between quarters
# don't -- 20% off the peak is well above normal noise but well under what PC Jeweller shows.
DEBT_DECLINE_MIN_PCT = 20
IMPORT_MATERIALS: list[str] = []

SKIP_NAME = re.compile(r"\b(finance|financial|fincorp|finserv|capital|credit|leasing|investments?|holdings?|securities|"
                       r"broking|bank|insurance|realty|real estate|properties|developers|estates?|hotels?|resorts?|"
                       r"hospitality|entertainment|media|films?|broadcast|software|infotech|infosystems|trading|"
                       r"exports? & imports?|commodities)\b", re.I)

# known_to_public() (shareholder count) is a proxy, not a guarantee: HMT Ltd passed it
# clean -- 1.6% ROCE, a "first_mover" moat match, and a shareholder base thinned out by
# decades of decline -- despite being a famous name (watches, machine tools) no screen
# should call hidden. LEGACY_BRAND is a hand-kept list of specific old PSU/legacy-brand
# companies for exactly that failure mode: real names, not a generic word list (nothing
# like "Hindustan" or "Bharat" alone -- Hindustan Unilever and Bharat Forge are neither
# old nor obscure). Seeded from the HMT case. Live-editable from the dashboard (Admin ->
# Logic Gates -> Legacy / PSU brand names, legacy_brand_names below) with no code change
# or deploy; the list baked in here is only the fallback for the (unlikely) case the
# defaults file on disk can't even be read -- see load_gates()/apply_gates().
def _brand_regex(names: list[str]) -> re.Pattern:
    return re.compile(r"\b(" + "|".join(re.escape(n) for n in names) + r")\b", re.I)


_LEGACY_BRAND_FALLBACK = ["HMT", "Scooters India", "Bharat Immunologicals", "Andrew Yule",
                          "Instrumentation Ltd", "Central Electronics Ltd", "Tungabhadra Steel",
                          "Hindustan Organic Chemicals", "Binny Ltd", "Mafatlal Industries", "Modi Rubber"]
LEGACY_BRAND = _brand_regex(_LEGACY_BRAND_FALLBACK)

# screener.in's sector path -> the board's theme names. First match wins.
THEMES = [
    (r"aerospace|defen[cs]e", "Defence & Aerospace"),
    (r"pharmaceutical|pharma|drug", "Pharma API & Fine Chemicals"),
    (r"medical equipment|healthcare equipment|medical device", "Medical Devices & Instruments"),
    (r"hospital|healthcare service|diagnostic|testing|laborator", "Healthcare & Testing Services"),
    (r"automobile|auto component|auto parts|tyre|tractor|two wheeler|commercial vehicle", "Auto & Mobility"),
    (r"electronic|semiconductor|it hardware|computer hardware", "Electronics & Semiconductors"),
    (r"electrical|cable|wire|power equipment|transformer|renewable|solar|batter|energy equipment", "Electricals & Energy Hardware"),
    (r"chemical|agrochemical|pesticide|fertili|pigment|dye", "Specialty Chemicals"),
    (r"textile|apparel|yarn|fibre|fiber|fabric|garment", "Textiles & Technical Textiles"),
    (r"packag|plastic|paper|printing|laminat", "Packaging, Plastics & Printing"),
    (r"cement|building|construction material|ceramic|tile|sanitary|plywood|glass", "Building Products & Systems"),
    (r"food|agri|dairy|sugar|tea|coffee|edible oil|feed|seed|beverage", "Agri & Food Processing"),
    (r"household|consumer durable|appliance|personal product|furniture|kitchen", "Consumer & Appliances"),
    (r"logistic|shipping|transport|railway|marine|port|courier", "Transport & Logistics"),
    (r"water|waste|environment", "Water & Environment"),
    (r"steel|iron|metal|alumin|copper|zinc|mining|mineral|refractor|graphite|alloy", "Advanced Materials & Minerals"),
    (r"industrial machinery|capital goods|engineering|machine|casting|forging|bearing|pump|compressor|valve|"
     r"industrial product|heavy electrical|construction machinery|tools", "Machinery & Precision Manufacturing"),
    (r"gas|petrochemical|industrial gases|carbon black", "Process Industries"),
]
EXCLUDED_SECTORS = re.compile(r"financial|bank|insurance|realty|real estate|hotel|restaurant|media|entertainment|"
                              r"software|it services|telecom service|retail|trading|education|utilities", re.I)

_MAKER = r"(?:manufacturer|company|companies|player|players|maker|makers|producer|producers|supplier|suppliers|exporter|exporters|provider|providers|firm|firms|entity|entities)"
EVIDENCE = {
    "import_substitution": re.compile(r"import[- ]substitut\w*|substitut\w* (?:for |of )?imports?|replac\w* (?:the )?imports?|"
                                      r"reduc\w* (?:the )?(?:country'?s |india'?s )?(?:dependence|reliance) on imports?|"
                                      r"indigenously (?:developed|designed|manufactured|built|made)|indigeni[sz](?:ed|ing|ation of)\b", re.I),
    "leading_maker": re.compile(r"(?:india'?s|in india'?s?|asia'?s|world'?s|the world'?s|global(?:ly)?)\s+(?:single\s+)?(?:largest|leading|biggest|foremost)\b|"
                                r"\b(?:the |a )?market leader(?:s|ship)? (?:in|of|for) (?!the future|its\b|our\b|the industry|the market)[\w-]+|"
                                r"\b(?:largest|leading|biggest|foremost)\s+(?:\w+\s+){0,5}" + _MAKER + r"\b"
                                r"(?:\s+of\s+[\w\s,&/()-]{1,70}?)?\s+(?:in india|in the country|in the indian|in asia|in the world|globally)", re.I),
    "market_share": re.compile(r"\b\d{1,2}(?:\.\d+)?\s?%\s+(?:\w+\s+){0,3}market share|"
                               r"market share of\s+(?:about|around|over|nearly|approximately|~)?\s*\d{1,2}(?:\.\d+)?\s?%", re.I),
    "sole_maker": re.compile(r"\b(?:only|sole|one of (?:the )?(?:only|few|two|three|four|handful of)|among (?:the )?(?:few|only|handful))\b"
                             r"\s+(?:[\w-]+\s+){0,7}" + _MAKER + r"\b(?:\s+[\w-]+){0,8}?\s+(?:in india|in the country|indian|domestic)", re.I),
    "first_mover": re.compile(r"\b(?:first|pioneer(?:ed|s|ing)?)\b\s+(?:[\w-]+\s+){0,6}(?:in india|in the country|indian (?:company|manufacturer))", re.I),
    # the company makes its own inputs: it keeps the supplier's margin and is harder to squeeze on supply
    "backward_integration": re.compile(r"\bbackward(?:ly)?[- ]integrat\w+|\bvertical(?:ly)?[- ]integrat\w+|"
                                       r"\b(?:fully|completely) integrated\s+(?:[\w-]+\s+){0,3}(?:manufactur\w+|facilit\w+|plants?|operations?|player|producer)|"
                                       r"\bintegrated manufacturing (?:facilit\w+|plants?|units?|operations?|capabilit\w+)", re.I),
}
STRONG = ("leading_maker", "market_share", "sole_maker", "first_mover")
NICHE = re.compile(r"\bniche\b", re.I)
APPROVAL = re.compile(r"\b(RDSO|DRDO|ISRO|HAL|BEL|BHEL|NPCIL|BARC|DGQA|CEMILAC|DGAQA|DGCA|USFDA|US ?FDA|EU[- ]GMP|NABL|AS ?9100|"
                      r"ASME|API monogram|IATF|NADCAP|Lloyd'?s Register|DNV|Indian (?:Navy|Army|Air Force|Railways)|"
                      r"railway approvals?|[Aa]pproved (?:vendor|supplier|source)|[Qq]ualified (?:vendor|supplier))\b")
# a sentence has to be about the company, not the industry
SELF = re.compile(r"\b(?:the company|your company|our company|we|our|us|the group)\b", re.I)
LABEL = {"import_substitution": "import substitution", "leading_maker": "India's leading/largest maker",
         "market_share": "a stated India market share", "sole_maker": "only / one of few Indian makers",
         "first_mover": "first / pioneer in India", "backward_integration": "backward integration",
         "niche": "a niche segment with a qualification"}
PDFTOTEXT = shutil.which("pdftotext")
AR_PAGES = 90
PROSPECTUS_PAGES = 300          # a prospectus puts "Our Business" far deeper in than an annual report does
# a guidance statement has to be self-referencing too, and either give a number
# or use unmistakably forward-looking language -- an order book or a capacity
# expansion is not guidance (see frontend/index.html's own "Guide %" caveat)
GUIDANCE_VERB_RX = re.compile(r"\b(?:guid(?:e|ance|ing)|expects?|targets?|aims?|anticipates?)\b", re.I)
GUIDANCE_GROWTH_WORD_RX = re.compile(r"\b(?:growth|grow(?:s|ing)?|increase|revenue|sales|turnover)\b", re.I)
GUIDANCE_PCT_RX = re.compile(r"(\d{1,3}(?:\.\d+)?)\s?%")
GUIDANCE_FLAG_RX = re.compile(r"\b(?:revenue|sales|turnover)\b[^.;]{0,40}?\bguid(?:e|ance|ing)\b|"
                              r"\bguid(?:e|ance|ing)\b[^.;]{0,40}?\b(?:revenue|sales|turnover)\b|"
                              r"\bexpects? (?:revenue|sales|turnover) (?:to grow|growth)\b|"
                              r"\bexpects? to grow(?: (?:revenue|sales|turnover))?\b|"
                              r"\btargets? (?:revenue |sales |turnover )?growth of\b|\baims? to (?:grow|double|triple)\b", re.I)

# capacity utilisation guidance: self-referencing, names utilisation, says it will
# rise, and ties that to a near-term period -- "we expect utilisation to improve"
# with no timeframe is not this; an operating-leverage inflection still to come,
# not one already reported, is the point.
CAPACITY_UTIL_RX = re.compile(r"\bcapacity utili[sz]ation\b|\butili[sz]ation (?:levels?|rates?)\b", re.I)
CAPACITY_RISE_RX = re.compile(r"\b(?:ramp(?:s|ing|[- ]?up)?|increas\w*|improv\w*|ris\w*|higher|pick(?:s|ing)?[- ]?up|"
                              r"scal\w*[- ]?up|reach\w*)\b", re.I)
NEAR_TERM_RX = re.compile(r"\bfrom (?:the )?next quarter\b|\bnext quarter onwards?\b|"
                          r"\bfrom (?:the )?(?:upcoming|coming) quarter\b|\bfrom Q[1-4]\s?(?:of\s+)?(?:FY)?\s?'?\d{2,4}\b|"
                          r"\bfrom (?:H1|H2)\s?(?:of\s+)?FY\s?'?\d{2,4}\b|"
                          r"\bin the (?:coming|next|upcoming) (?:quarter|few quarters|months)\b|"
                          r"\bfrom (?:the )?(?:current|next|this) fiscal\b|\bfrom FY\s?'?\d{2,4}\b|"
                          r"\bgoing forward\b|\bin the near term\b", re.I)

# product-mix pivot / new venture: self-referencing, names a strategic move
# (diversify, foray, pivot, new line) AND ties it explicitly to a change in
# market or industry demand -- routine capacity addition on the same product
# is not this; the point is a company repositioning for where demand is going.
PIVOT_VERB_RX = re.compile(r"\bdiversify(?:ing|ied)?\b|\bforay(?:ing|ed)?(?: into)?\b|\bpivot(?:ing|ed)?(?: to| towards)?\b|"
                           r"\bventur\w* into\b|\benter(?:ing|ed)? into (?:the |a )?(?:new )?(?:business|segment|market|space)\b|"
                           r"\bexpand(?:ing|ed)? into\b|\bnew (?:product|business) (?:line|segment|vertical|category)\b|"
                           r"\bshift(?:ing|ed)? (?:its |our )?(?:product )?(?:mix|focus)\b|"
                           r"\btransition(?:ing|ed)? (?:to|towards)\b|\brepositioning\b", re.I)
DEMAND_SHIFT_RX = re.compile(r"\bgrowing demand\b|\brising demand\b|\bincreasing demand\b|\bemerging demand\b|"
                             r"\bnew (?:demand|opportunit\w+)\b|\bcapitali[sz]e? on\b|"
                             r"\btap(?:ping)? (?:into )?(?:the )?(?:growing|rising|new) (?:demand|market|opportunity)\b|"
                             r"\bchanging (?:industry|market) (?:dynamics|landscape|trends?)\b|"
                             r"\bshift(?:ing)? (?:consumer|market|industry) (?:preferences?|trends?)\b|"
                             r"\bindustry (?:shift|transition)\b|\bemerging (?:segment|technology|trend)\b|"
                             r"\bnext[- ]generation\b", re.I)


def find_capacity_util(text: str, name: str | None, source: str) -> dict | None:
    """A self-referencing sentence saying capacity utilisation is set to rise
    from a named near-term period (Logic Gates concept: an operating-leverage
    inflection the market hasn't priced in yet, not one already reported)."""
    short = _short_name(name)
    self_rx = re.compile(SELF.pattern + (r"|\b" + re.escape(short) + r"\b" if short else ""), re.I)
    for sent in sentences(text):
        if self_rx.search(sent) and CAPACITY_UTIL_RX.search(sent) and CAPACITY_RISE_RX.search(sent) \
                and NEAR_TERM_RX.search(sent):
            return {"text": sent, "source": source}
    return None


def find_product_pivot(text: str, name: str | None, source: str) -> dict | None:
    """A self-referencing sentence describing a product-mix change or new
    venture explicitly tied to a shift in market/industry demand."""
    short = _short_name(name)
    self_rx = re.compile(SELF.pattern + (r"|\b" + re.escape(short) + r"\b" if short else ""), re.I)
    for sent in sentences(text):
        if self_rx.search(sent) and PIVOT_VERB_RX.search(sent) and DEMAND_SHIFT_RX.search(sent):
            return {"text": sent, "source": source}
    return None


def load_gates() -> dict:
    """The effective Logic Gates: the dashboard's live override merged over
    the built-in defaults, fetched over plain HTTP (this script has no
    database access, running in GitHub Actions) -- or the local defaults
    file alone if the site can't be reached, so a run never hard-fails on it."""
    try:
        defaults = json.loads(GATES_DEFAULTS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        defaults = {"hard_gates": {}, "flags": {}, "moat_keywords": {}, "import_substitution_materials": [], "legacy_brand_names": []}
    try:
        r = requests.get(f"{DASHBOARD_URL}/api/meta/logic-gates", timeout=15)
        r.raise_for_status()
        live = r.json()
        return {k: live.get(k, defaults.get(k)) for k in
                ("hard_gates", "flags", "moat_keywords", "import_substitution_materials", "legacy_brand_names")}
    except (requests.RequestException, ValueError) as e:
        print(f"auto-screen: could not fetch live Logic Gates ({e}); using the built-in defaults")
        return defaults


def apply_gates(cfg: dict) -> None:
    """Push a loaded gates config into the module's globals: the numeric
    thresholds gates()/score() read, extra moat keywords and import-
    substitution materials layered onto the built-in evidence patterns,
    and legacy_brand_names replacing LEGACY_BRAND outright (like
    import_substitution_materials, not layered -- an admin's list is
    the whole list, not an addition to the built-in fallback)."""
    global CAP_MIN, CAP_MAX_T1, CAP_MAX_T2, PROMOTER_MIN, PUBLIC_MAX, ROCE_MIN, ROE_MIN, INST_TIER1_MIN
    global SMID_CAP_MAX, SMID_HOLDERS_MAX
    global HOLDERS_MAX_T1, HOLDERS_MAX_T2, PE_OVERHANG_MIN, CWIP_OVERHANG_MIN, CWIP_HEAVY_MIN
    global GUIDANCE_OVER_PCT, PAT_LOOKBACK, PE_PENALTY_MIN, DEBT_DECLINE_MIN_PCT, IMPORT_MATERIALS, LEGACY_BRAND
    hg, fl = cfg.get("hard_gates") or {}, cfg.get("flags") or {}
    CAP_MIN = hg.get("market_cap_min_cr", CAP_MIN)
    CAP_MAX_T1 = hg.get("market_cap_max_tier1_cr", CAP_MAX_T1)
    CAP_MAX_T2 = hg.get("market_cap_max_tier2_cr", CAP_MAX_T2)
    PROMOTER_MIN = hg.get("promoter_min_pct", PROMOTER_MIN)
    PUBLIC_MAX = hg.get("public_max_pct", PUBLIC_MAX)
    ROCE_MIN = hg.get("roce_min_pct", ROCE_MIN)
    ROE_MIN = hg.get("roe_min_pct", ROE_MIN)
    INST_TIER1_MIN = hg.get("institutional_tier1_min_pct", INST_TIER1_MIN)
    HOLDERS_MAX_T1 = hg.get("shareholders_max_tier1", HOLDERS_MAX_T1)
    HOLDERS_MAX_T2 = hg.get("shareholders_max_tier2", HOLDERS_MAX_T2)
    SMID_CAP_MAX = hg.get("smid_market_cap_max_cr", SMID_CAP_MAX)
    SMID_HOLDERS_MAX = hg.get("smid_shareholders_max", SMID_HOLDERS_MAX)
    PE_OVERHANG_MIN = fl.get("pe_overhang_min", PE_OVERHANG_MIN)
    CWIP_OVERHANG_MIN = fl.get("cwip_overhang_min_pct", CWIP_OVERHANG_MIN)
    CWIP_HEAVY_MIN = fl.get("cwip_heavy_min_pct", CWIP_HEAVY_MIN)
    GUIDANCE_OVER_PCT = fl.get("guidance_over_pct", GUIDANCE_OVER_PCT)
    PAT_LOOKBACK = int(fl.get("pat_turnaround_lookback_periods", PAT_LOOKBACK))
    PE_PENALTY_MIN = fl.get("pe_penalty_min", PE_PENALTY_MIN)
    DEBT_DECLINE_MIN_PCT = fl.get("debt_decline_min_pct", DEBT_DECLINE_MIN_PCT)
    IMPORT_MATERIALS = [m.strip() for m in (cfg.get("import_substitution_materials") or []) if m and m.strip()]
    brand_names = [n.strip() for n in (cfg.get("legacy_brand_names") or []) if n and n.strip()]
    if brand_names:
        LEGACY_BRAND = _brand_regex(brand_names)
    for cat, extra in (cfg.get("moat_keywords") or {}).items():
        phrases = [p.strip() for p in (extra or []) if p and p.strip()]
        if phrases and cat in EVIDENCE:
            rx = EVIDENCE[cat]
            EVIDENCE[cat] = re.compile(rx.pattern + "|" + "|".join(re.escape(p) for p in phrases), rx.flags)


# ------------------------------------------------------------------ universe
def _get(url: str, headers=EXCHANGE_HEADERS, timeout=60):
    r = requests.get(url, headers=headers, timeout=timeout)
    r.raise_for_status()
    return r


def universe() -> list[dict]:
    """Every NSE mainboard and SME listing, keyed by ISIN, with BSE codes where BSE also lists the
    company. BSE's API blocks GitHub Actions runners (403), so it is best-effort only: market cap
    is checked on screener.in from the candidate page (gates()), not from the exchange list."""
    by_isin: dict[str, dict] = {}
    try:
        bse_rows = _get("https://api.bseindia.com/BseIndiaAPI/api/ListofScripData/w?Group=&Scripcode=&industry=&segment=Equity&status=Active").json()
    except requests.RequestException as e:
        print(f"auto-screen: BSE listings unavailable ({e}); using NSE listings only")
        bse_rows = []
    for row in bse_rows:
        isin = (row.get("ISIN_NUMBER") or "").strip()
        if isin:
            by_isin[isin] = {"isin": isin, "name": row.get("Issuer_Name") or row.get("Scrip_Name") or "",
                             "bse_code": str(row.get("SCRIP_CD") or ""), "nse_code": None, "mcap": None}
    nse_urls = [("NSE", "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"),
                ("NSE-SME", "https://nsearchives.nseindia.com/emerge/corporates/content/SME_EQUITY_L.csv")]
    for board, url in nse_urls:
        lines = _get(url, headers={**EXCHANGE_HEADERS, "Referer": "https://www.nseindia.com/"}).text.splitlines()
        head = [h.strip().upper() for h in lines[0].split(",")]
        i_sym, i_name = 0, 1
        i_isin = next((i for i, h in enumerate(head) if "ISIN" in h), None)
        i_date = next((i for i, h in enumerate(head) if "LISTING" in h), None)
        for line in lines[1:]:
            c = [x.strip() for x in line.split(",")]
            if i_isin is None or len(c) <= i_isin:
                continue
            isin, sym = c[i_isin], c[i_sym]
            listed = c[i_date] if i_date is not None and len(c) > i_date else None
            if isin in by_isin:
                by_isin[isin]["nse_code"] = sym
                by_isin[isin]["listed"] = listed
            else:
                by_isin[isin] = {"isin": isin, "name": c[i_name], "bse_code": None, "nse_code": sym, "mcap": None,
                                 "listed": listed}
    return list(by_isin.values())


# ------------------------------------------------------------------ screener page
def _num(text):
    if text is None:
        return None
    cleaned = re.sub(r"[^\d.\-]", "", text)
    try:
        return float(cleaned) if cleaned not in ("", "-", ".") else None
    except ValueError:
        return None


def fetch_page(cand: dict) -> tuple[str, BeautifulSoup] | None:
    for code in (cand.get("nse_code"), cand.get("bse_code")):
        if not code:
            continue
        r = requests.get(f"https://www.screener.in/company/{code}/", headers=HEADERS, timeout=25)
        time.sleep(DELAY)
        if r.status_code == 404:
            continue
        r.raise_for_status()
        return code, BeautifulSoup(r.text, "html.parser")
    return None


def parse(soup: BeautifulSoup) -> dict:
    out: dict = {}
    for li in soup.select("#top-ratios li"):
        n, v = li.select_one(".name"), li.select_one(".number")
        if not n or not v:
            continue
        label, value = n.get_text(strip=True).lower(), _num(v.get_text(strip=True))
        if value is None:
            continue
        if "market cap" in label:
            out["market_cap_cr"] = value
        elif label == "current price":
            out["price"] = value
        elif "stock p/e" in label:
            out["pe"] = value
        elif "roce" in label:
            out["roce_pct"] = value
        elif "roe" in label:
            out["roe_pct"] = value
    table = soup.select_one("#shareholding table")
    if table:
        for row in table.select("tbody tr"):
            cells = row.select("td")
            if len(cells) < 2:
                continue
            label, value = cells[0].get_text(" ", strip=True).lower(), _num(cells[-1].get_text(strip=True))
            if value is None:
                continue
            if label.startswith("promoter"):
                out["promoter_pct"] = value
            elif "fii" in label:
                out["fii_pct"] = value
            elif "dii" in label:
                out["dii_pct"] = value
            elif "public" in label:
                out["public_pct"] = value
            elif "shareholders" in label:
                out["num_shareholders"] = int(value)
    bs = soup.select_one("#balance-sheet")
    if bs:
        for row in bs.select("table tbody tr"):
            cells = row.select("td, th")
            if len(cells) < 2:
                continue
            label = cells[0].get_text(" ", strip=True).lower()
            if label.startswith("borrowings"):
                # the full multi-period run, not just the latest column -- debt_restructuring()
                # needs to see the peak before the paydown, the same way pat_series_cr does
                out["borrowings_series_cr"] = [_num(c.get_text(strip=True)) for c in cells[1:]]
                continue
            value = _num(cells[-1].get_text(strip=True))   # latest (rightmost) column
            if value is None:
                continue
            if label.startswith("fixed assets"):
                out["net_block_cr"] = value
            elif label == "cwip":
                out["cwip_cr"] = value
    if out.get("net_block_cr"):
        out["cwip_pct_net_block"] = round(100 * (out.get("cwip_cr") or 0) / out["net_block_cr"], 1)
    pl = soup.select_one("#profit-loss")
    if pl:
        head = pl.select_one("table thead tr")
        has_ttm = bool(head) and head.select("th")[-1].get_text(strip=True) == "TTM"
        row = next((r for r in pl.select("table tbody tr") if r.select("td")[0].get_text(" ", strip=True).lower().startswith("net profit")), None)
        if row:
            vals = [_num(c.get_text(strip=True)) for c in row.select("td")[1:]]   # skip the row label, itself a td here
            out["pat_series_cr"] = vals[:-1] if has_ttm else vals   # drop the trailing TTM column, not a fiscal period
    title = soup.select_one("h1")
    out["name"] = title.get_text(" ", strip=True) if title else None
    about = soup.select_one(".company-profile .about") or soup.select_one(".about")
    points = soup.select_one(".company-profile .commentary") or soup.select_one(".commentary")
    out["about"] = re.sub(r"\s*\[\d+\]", "", about.get_text(" ", strip=True)) if about else ""
    out["key_points"] = re.sub(r"\s*\[\d+\]", "", points.get_text(" ", strip=True)) if points else ""
    peers = soup.select_one("#peers")
    path = [a.get_text(strip=True) for a in peers.select('a[href^="/market/"]')] if peers else []
    out["sector_path"] = [p for i, p in enumerate(path) if p and p not in path[:i]]
    return out


# ------------------------------------------------------------------ rules
def known_to_public(p: dict, tier: int) -> str | None:
    """Shareholder count over the tier limit, this screen's proxy for "the
    public already knows about this one" -- Raymond Lifestyle (market cap
    Rs 4,002cr, comfortably microcap) still has 138,586 shareholders; a
    company that many people already hold isn't hidden, whatever else is
    true about it. Checked on every admission path in main() below,
    including moat/guidance/PAT-turnaround -- never skippable, unlike the
    fundamentals gates in gates()."""
    holders = p.get("num_shareholders")
    limit = HOLDERS_MAX_T1 if tier == 1 else HOLDERS_MAX_T2
    if holders is not None and holders >= limit:
        return f"{holders:,} shareholders -- already public knowledge, over the {limit:,} limit"
    return None


def smid_blocked(p: dict) -> str | None:
    """Why a widely-held company cannot enter the small & mid cap tier either, or None if it can."""
    holders, cap = p.get("num_shareholders"), p.get("market_cap_cr")
    if holders is not None and holders >= SMID_HOLDERS_MAX:
        return f"{holders:,} shareholders, over the small & mid cap tier's {SMID_HOLDERS_MAX:,} limit"
    if cap is not None and cap > SMID_CAP_MAX:
        return f"market cap {cap} cr, over the small & mid cap tier's Rs {SMID_CAP_MAX:,} cr limit"
    return None


def gates(p: dict) -> tuple[list[str], int]:
    fails = []
    inst = (p.get("fii_pct") or 0) + (p.get("dii_pct") or 0)
    tier = 1 if inst >= INST_TIER1_MIN else 2
    cap = p.get("market_cap_cr")
    if cap is None or not (CAP_MIN <= cap <= (CAP_MAX_T1 if tier == 1 else CAP_MAX_T2)):
        fails.append(f"market cap {cap} cr outside Rs {CAP_MIN}-{CAP_MAX_T1 if tier == 1 else CAP_MAX_T2} cr")
    if (p.get("promoter_pct") or 0) < PROMOTER_MIN:
        fails.append(f"promoter {p.get('promoter_pct')}% under {PROMOTER_MIN}%")
    if p.get("public_pct") is not None and p["public_pct"] > PUBLIC_MAX:
        fails.append(f"public {p['public_pct']}% over {PUBLIC_MAX}%")
    if (p.get("roce_pct") or 0) < ROCE_MIN:
        fails.append(f"ROCE {p.get('roce_pct')}% under {ROCE_MIN}%")
    if (p.get("roe_pct") or 0) <= ROE_MIN:
        fails.append(f"ROE {p.get('roe_pct')}% not above {ROE_MIN}%")
    known = known_to_public(p, tier)
    if known:
        fails.append(known)
    return fails, tier


def theme_for(p: dict) -> str | None:
    path = " / ".join(p.get("sector_path") or [])
    if not path or EXCLUDED_SECTORS.search(path):
        return None
    for pattern, theme in THEMES:
        if re.search(pattern, path, re.I):
            return theme
    return None


def sentences(text: str) -> list[str]:
    """Sentences, never running across a blank line (a PDF's paragraphs,
    headings and table cells are separated by those)."""
    out = []
    for block in re.split(r"\n\s*\n|\f", text or ""):
        block = re.sub(r"\s+", " ", block).strip()
        out += [x.strip() for x in re.split(r"(?<=[.!?])\s+(?=[A-Z(\"“])", block) if 25 < len(x.strip()) < 450]
    return out


def _short_name(name: str | None) -> str | None:
    words = [w for w in re.findall(r"[A-Za-z][A-Za-z&-]+", name or "")
             if w.lower() not in ("limited", "ltd", "india", "industries", "the", "and", "private", "pvt", "company")]
    # "Bharat" or an acronym like "IVP"; not a two-letter fragment
    return words[0] if words and (len(words[0]) >= 4 or (len(words[0]) == 3 and words[0].isupper())) else None


_PRODUCE_VERB = re.compile(r"\b(?:manufactur\w*|produc\w*|makes?|making|process\w*|develops?|supplies|supplied|"
                           r"exports?)\b", re.I)


def find_evidence(text: str, name: str | None, source: str, need_self: bool) -> dict[str, dict]:
    """Moat statements in `text`. Profile text is the company describing itself
    already; annual-report sentences must also name the company."""
    short = _short_name(name)
    self_rx = re.compile(SELF.pattern + (r"|\b" + re.escape(short) + r"\b" if short else ""), re.I)
    found: dict[str, dict] = {}
    niche = approval = None
    for sent in sentences(text):
        if need_self and not self_rx.search(sent):
            continue
        for key, rx in EVIDENCE.items():
            if key in found:
                continue
            m = rx.search(sent)
            # in a report the company has to be the subject: named just before the claim
            if m and (not need_self or self_rx.search(sent[max(0, m.start() - 100):m.end()])):
                found[key] = {"text": sent, "source": source}
        # a named heavily-imported material (Logic Gates -> import substitution materials),
        # alongside a make/produce verb and, for annual-report text, the company as subject
        if "import_substitution" not in found and IMPORT_MATERIALS:
            low = sent.lower()
            hit = next((m for m in IMPORT_MATERIALS if m.lower() in low), None)
            if hit and _PRODUCE_VERB.search(sent) and (not need_self or self_rx.search(sent)):
                found["import_substitution"] = {"text": sent, "source": source, "material": hit}
        if niche is None and NICHE.search(sent) and (not need_self or self_rx.search(sent)):
            niche = sent
        if approval is None and APPROVAL.search(sent) and (not need_self or self_rx.search(sent)):
            approval = sent
    # a niche claim and an approval may sit anywhere in the same document
    if niche and approval:
        found["niche"] = {"text": niche if niche == approval else f"{niche} … {approval}", "source": source}
    return found


def find_guidance(text: str, name: str | None, source: str) -> dict | None:
    """A self-referencing, forward-looking growth statement (Logic Gates ->
    guidance). An order book or a capacity expansion is not guidance -- this
    only matches an explicit guide/expect/target/aim verb. Low confidence by
    nature (a paraphrase in an annual report, not a verified transcript), so
    the matched sentence always travels with the flag for manual checking."""
    short = _short_name(name)
    self_rx = re.compile(SELF.pattern + (r"|\b" + re.escape(short) + r"\b" if short else ""), re.I)
    unquantified = None
    for sent in sentences(text):
        if not self_rx.search(sent):
            continue
        vm = GUIDANCE_VERB_RX.search(sent)
        if vm:
            # the growth word and the percentage must sit near the guidance verb,
            # not just somewhere else in a long, unrelated sentence
            window = sent[max(0, vm.start() - 60):vm.end() + 80]
            if GUIDANCE_GROWTH_WORD_RX.search(window):
                pm = GUIDANCE_PCT_RX.search(window)
                if pm:
                    return {"pct": float(pm.group(1)), "text": sent, "source": source}
        if unquantified is None and GUIDANCE_FLAG_RX.search(sent):
            unquantified = sent
    return {"pct": None, "text": unquantified, "source": source} if unquantified else None


def annual_report_link(soup: BeautifulSoup) -> tuple[str, str] | None:
    for a in soup.select("#documents .annual-reports a, .annual-reports a"):
        href = a.get("href") or ""
        label = a.get_text(" ", strip=True)
        if href.lower().split("?")[0].endswith(".pdf") and "annual report" in label.lower():
            year = re.search(r"20\d\d", label)
            return href, f"Annual Report {year.group(0)}" if year else "latest annual report"
    return None


def concall_link(soup: BeautifulSoup) -> tuple[str, str] | None:
    """The newest concall transcript screener.in lists, else the newest investor presentation. A company
    listed through a demerger has no prospectus and, for its first year, no annual report: the call is
    the only place it has described its own business."""
    links = [(a.get_text(" ", strip=True).lower(), a.get("href") or "") for a in soup.select("#documents .concalls a, .concalls a")]
    for want, label in (("transcript", "Concall transcript"), ("ppt", "Investor presentation")):
        for text, href in links:
            if text == want and href.lower().startswith("http"):
                return href, label
    return None


def unjudged(seen: dict, listed: str | None, today: str) -> bool:
    """True when an earlier check could not judge the company and a week has passed, so it is due again."""
    if seen["on"] > (date.fromisoformat(today) - timedelta(days=EARLY_RECHECK_DAYS)).isoformat():
        return False
    if seen["result"] == "error":
        return True
    if seen["result"] == "not on screener" or (seen["result"] == "sector" and seen.get("detail") == "no sector"):
        try:
            age = (date.fromisoformat(today) - datetime.strptime((listed or "").title(), "%d-%b-%Y").date()).days
        except ValueError:
            return False
        return age <= NEW_LISTING_DAYS
    return False


def annual_report_text(url: str, pages: int = AR_PAGES) -> str:
    if not PDFTOTEXT:
        return ""
    r = requests.get(url, headers=EXCHANGE_HEADERS | {"Accept": "application/pdf,*/*"}, timeout=90)
    r.raise_for_status()
    if not r.content.startswith(b"%PDF") or len(r.content) > 60_000_000:
        return ""
    fd, pdf = tempfile.mkstemp(suffix=".pdf")
    try:
        os.write(fd, r.content)
        os.close(fd)
        out = subprocess.run([PDFTOTEXT, "-q", "-l", str(pages), pdf, "-"], capture_output=True, timeout=120)
        return out.stdout.decode("utf-8", "ignore")
    finally:
        try:
            os.remove(pdf)
        except OSError:
            pass


def moat_evidence(p: dict, soup: BeautifulSoup | None = None, prospectus: str | None = None) -> tuple[dict[str, dict], dict | None, dict | None, dict | None]:
    found = find_evidence(p.get("about", "") + " " + p.get("key_points", ""), p.get("name"),
                          "screener.in company profile", need_self=False)
    if any(k in found for k in STRONG) or soup is None:
        return found, None, None, None
    link, pages, call = annual_report_link(soup), AR_PAGES, False
    if not link and prospectus:
        # a fresh listing has no annual report yet: its prospectus is the company describing itself
        link, pages = (prospectus, "Prospectus"), PROSPECTUS_PAGES
    if not link:
        # neither: a demerged company in its first year. Its concall is the company describing itself
        link, pages, call = concall_link(soup), AR_PAGES, True
    if not link:
        return found, None, None, None
    try:
        text = annual_report_text(link[0], pages)
    except (requests.RequestException, subprocess.SubprocessError, OSError):
        return found, None, None, None
    for key, val in find_evidence(text, p.get("name"), link[1], need_self=True).items():
        found.setdefault(key, {**val, "url": link[0]})
    if call:
        # a call also carries analysts' questions ("we have clear guidance, but..."): too loose to read
        # guidance, capacity or a pivot from, so a call can only supply the moat statement
        return found, None, None, None
    # guidance, capacity-utilisation and product-pivot statements can only be read
    # from the annual report -- the profile/key-points blurb is too short to carry
    # a genuine forward-looking statement
    guidance = find_guidance(text, p.get("name"), link[1])
    if guidance:
        guidance["url"] = link[0]
    capacity_util = find_capacity_util(text, p.get("name"), link[1])
    if capacity_util:
        capacity_util["url"] = link[0]
    product_pivot = find_product_pivot(text, p.get("name"), link[1])
    if product_pivot:
        product_pivot["url"] = link[0]
    return found, guidance, capacity_util, product_pivot


def pat_turnaround(series: list) -> bool:
    """Latest reported period profitable after a loss in at least one of the
    previous PAT_LOOKBACK periods (Logic Gates -> PAT turnaround lookback)."""
    vals = [v for v in (series or []) if v is not None]
    if len(vals) < 2:
        return False
    latest, prior = vals[-1], vals[max(0, len(vals) - 1 - PAT_LOOKBACK):-1]
    return latest > 0 and any(v < 0 for v in prior)


def debt_restructuring(borrowings_series: list, pat_series: list) -> bool:
    """Borrowings down at least DEBT_DECLINE_MIN_PCT off their peak within the last
    PAT_LOOKBACK periods, together with pat_turnaround() on the same window -- the
    PC Jeweller pattern (a CDR-driven paydown paired with a return to profit), not
    just any company whose debt happens to be drifting down while it stays healthy."""
    debt = [v for v in (borrowings_series or []) if v is not None]
    if len(debt) < 2:
        return False
    window = debt[max(0, len(debt) - 1 - PAT_LOOKBACK):]
    if len(window) < 2:
        return False
    peak, latest = max(window[:-1]), window[-1]
    if peak <= 0:
        return False
    debt_falling = (peak - latest) / peak * 100 >= DEBT_DECLINE_MIN_PCT
    return debt_falling and pat_turnaround(pat_series)


def capex_flags(pe, cwip_pct_net_block) -> tuple[bool, bool]:
    """(capex_overhang, capex_heavy) -- see frontend/index.html's own definitions."""
    if cwip_pct_net_block is None:
        return False, False
    heavy = cwip_pct_net_block >= CWIP_HEAVY_MIN
    overhang = pe is not None and pe > PE_OVERHANG_MIN and cwip_pct_net_block >= CWIP_OVERHANG_MIN
    return overhang, heavy


def score(p: dict, ev: dict, tier: int) -> tuple[float, dict, list[str]]:
    """The board's six pillars, from what an automated screen can see."""
    roce, roe, pe = p.get("roce_pct") or 0, p.get("roe_pct") or 0, p.get("pe")
    prom = p.get("promoter_pct") or 0
    inst = (p.get("fii_pct") or 0) + (p.get("dii_pct") or 0)
    cap, holders = p.get("market_cap_cr") or 0, p.get("num_shareholders")

    strong = sum(1 for k in STRONG if k in ev)
    s_moat = min(25, 8 * strong + (4 if "niche" in ev else 0) + (5 if roce >= 30 else 4 if roce >= 20 else 3 if roce >= 15 else 2))
    s_import = 0
    if "import_substitution" in ev:
        s_import = 14 + (6 if re.search(r"replac\w* imports? of|substitute for|import[- ]substitut\w* (?:of|for|in)", ev["import_substitution"]["text"], re.I) else 0)
    s_prom = 15 if 55 <= prom <= 70 else 12 if 50 <= prom < 55 or 70 < prom <= 75 else 9 if 45 <= prom < 50 or 75 < prom <= 80 else 7 if prom > 80 else 6
    has_both = (p.get("fii_pct") or 0) > 0 and (p.get("dii_pct") or 0) > 0
    s_inst = (15 if has_both else 12) if 2 <= inst <= 15 else 9 if 1 <= inst < 2 else 8 if 15 < inst <= 25 else 4 if inst > 25 else 3
    s_cov = (8 if cap <= 1000 else 6 if cap <= 2000 else 3) + (3 if holders is None else 7 if holders < 10000 else 5 if holders < 25000 else 3)
    s_fin = min(10, (5 if roe >= 20 else 3 if roe >= 12 else 1) + (3 if pe is not None and pe <= 40 else 1 if pe is not None and pe <= 60 else 0) + (2 if roce >= 20 else 0))

    penalties = []
    if tier == 2:
        penalties.append(("Tier 2: FII + DII under 1%", 3))
    if holders is not None and holders < 1500:
        penalties.append((f"only {holders:,} shareholders", 7))
    elif holders is not None and holders < 3000:
        penalties.append((f"only {holders:,} shareholders", 5))
    if pe is not None and pe > PE_PENALTY_MIN:
        penalties.append((f"P/E {pe} above {PE_PENALTY_MIN}", 3))
    raw = s_moat + s_import + s_prom + s_inst + s_cov + s_fin
    pen = sum(v for _, v in penalties)
    pillars = {"s_moat": s_moat, "s_import_sub": s_import, "s_promoter": s_prom, "s_institutional": s_inst,
               "s_undercovered": s_cov, "s_financials": s_fin}
    return round(raw - pen, 1), {**pillars, "score": raw, "risk_penalty": pen}, [f"{t} (-{v})" for t, v in penalties]


def record(code: str, cand: dict, p: dict, ev: dict, tier: int, theme: str, today: str,
           guidance: dict | None = None, fails: list[str] | None = None,
           capacity_util: dict | None = None, product_pivot: dict | None = None) -> dict:
    final, parts, penalty_detail = score(p, ev, tier)
    path = p.get("sector_path") or []
    evidence_lines = [f"{LABEL[k]} ({v['source']}): “{v['text']}”" for k, v in ev.items()]
    imp = ev.get("import_substitution")
    imp_note = (f"Company-stated ({imp['source']}{', names ' + imp['material'] if imp.get('material') else ''}): “{imp['text']}”"
               if imp else "None found in the company's profile or annual report.")
    cwip_pct = p.get("cwip_pct_net_block")
    capex_overhang, capex_heavy = capex_flags(p.get("pe"), cwip_pct)
    turned = pat_turnaround(p.get("pat_series_cr") or [])
    debt_fix = debt_restructuring(p.get("borrowings_series_cr") or [], p.get("pat_series_cr") or [])
    guidance_pct = guidance.get("pct") if guidance else None
    fails = fails or []
    if evidence_lines:
        moat_note = "Auto-screen found the company describing itself with: " + " · ".join(evidence_lines)
    elif turned:
        moat_note = "No moat evidence found -- added on the PAT-turnaround gate alone (see pat_turnaround below)."
    elif capacity_util:
        moat_note = "No moat evidence found -- added on the capacity-utilisation gate alone (see capacity_util_note below)."
    elif product_pivot:
        moat_note = "No moat evidence found -- added on the product-pivot gate alone (see product_pivot_note below)."
    else:
        moat_note = "No moat evidence found -- added on the management-guidance gate alone (see guidance_note below)."
    warn = ["Auto-added by the daily screen: numbers are from screener.in and the moat evidence is the "
            "company's own description (profile or annual report) matched by rules. Nobody has researched this company yet."]
    if fails:
        warn.append("Added despite failing the fundamentals gates below -- it cleared moat, guidance, PAT-turnaround, "
                     "capacity-utilisation or product-pivot on its own, which this screen treats as sufficient by "
                     "itself; financials are not a blocker for that path.")
    return {
        "code": code,
        "name": p.get("name") or cand.get("name"),
        "nse_code": cand.get("nse_code"),
        "bse_code": cand.get("bse_code"),
        "sector": path[-2] if len(path) >= 2 else (path[-1] if path else None),
        "industry": path[-1] if path else None,
        "theme": theme,
        "theme_detail": " > ".join(path),
        "screen": "auto",
        "source": "auto",
        "rubric": "auto",
        "claim_grade": "company-stated",
        "added_on": today,
        "tier": tier,
        "has_lens_data": False,
        "market_cap_cr": p.get("market_cap_cr"), "price": p.get("price"), "pe": p.get("pe"),
        "roce_pct": p.get("roce_pct"), "roe_pct": p.get("roe_pct"),
        "promoter_pct": p.get("promoter_pct"), "fii_pct": p.get("fii_pct"), "dii_pct": p.get("dii_pct"),
        "public_pct": p.get("public_pct"), "num_shareholders": p.get("num_shareholders"),
        "business": " ".join(x for x in (p.get("about"), p.get("key_points")) if x)[:1200],
        "moat_note": moat_note,
        "import_substitution": imp_note,
        "cwip_pct_net_block": cwip_pct,
        "capex_overhang": capex_overhang,
        "capex_heavy": capex_heavy,
        "pat_turnaround": turned,
        "debt_restructuring": debt_fix,
        "guidance_pct": guidance_pct,
        "guidance_over15": guidance_pct is not None and guidance_pct > GUIDANCE_OVER_PCT,
        "guidance_flag": guidance is not None,
        "guidance_note": (f"Auto-detected, unverified ({guidance['source']}): “{guidance['text']}”" if guidance and guidance.get("text") else None),
        "capacity_util_flag": capacity_util is not None,
        "capacity_util_note": (f"Auto-detected, unverified ({capacity_util['source']}): “{capacity_util['text']}”"
                               if capacity_util else None),
        "product_pivot_flag": product_pivot is not None,
        "product_pivot_note": (f"Auto-detected, unverified ({product_pivot['source']}): “{product_pivot['text']}”"
                               if product_pivot else None),
        "evidence_sources": sorted({v.get("url") or "https://www.screener.in/company/" + code + "/" for v in ev.values()}),
        "final_score": final,
        "adj_score": final,
        "penalty_detail": penalty_detail,
        "gate_failures": fails,
        "warnings": warn,
        "score_rationale": "Automated six-pillar score from screener.in numbers and matched moat statements (see backend/scripts/auto_screen.py).",
        **parts,
    }


# ------------------------------------------------------------------ run
def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-add", type=int, default=10)
    ap.add_argument("--max-add-smid", type=int, default=5, help="most small & mid cap tier companies to add in one run")
    ap.add_argument("--budget", type=int, default=400, help="most company pages to fetch in one run")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    gates_cfg = load_gates()
    apply_gates(gates_cfg)
    print(f"auto-screen: gates -- cap Rs {CAP_MIN}-{CAP_MAX_T1}/{CAP_MAX_T2} cr, promoter >= {PROMOTER_MIN}%, "
          f"public <= {PUBLIC_MAX}%, ROCE >= {ROCE_MIN}%, ROE > {ROE_MIN}%, shareholders < {HOLDERS_MAX_T1:,}/{HOLDERS_MAX_T2:,}"
          + (f"; {sum(len(v) for v in (gates_cfg.get('moat_keywords') or {}).values())} extra moat keyword(s), "
             f"{len(IMPORT_MATERIALS)} import-substitution material(s)" if gates_cfg.get("moat_keywords") or IMPORT_MATERIALS else ""))

    today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
    companies = json.loads(COMPANIES.read_text(encoding="utf-8"))
    on_board = set()
    for c in companies:
        for k in ("code", "nse_code", "bse_code"):
            if c.get(k):
                on_board.add(str(c[k]).upper())
    # ruled out of the queue only for being widely held: not hidden, but the small & mid cap tier may take it
    ruled_out = {str(q.get("sym")).upper() for q in load_json(QUEUE, []) if q.get("verdict") == "ruled_out"
                 and not str(q.get("verdict_reason") or "").startswith("Not hidden:")}
    # prospectus links the new-listings discovery scan already found, for companies with no annual report yet
    prospectus = {q.get("isin"): ((q.get("profile") or {}).get("source") or {}).get("url") for q in load_json(QUEUE, [])
                  if ((q.get("profile") or {}).get("source") or {}).get("url")}
    state = load_json(STATE, {"checked": {}, "runs": []})
    recheck_before = (date.fromisoformat(today) - timedelta(days=RECHECK_DAYS)).isoformat()

    pool = []
    for cand in universe():
        keys = {str(x).upper() for x in (cand.get("nse_code"), cand.get("bse_code")) if x}
        if keys & on_board or keys & ruled_out or SKIP_NAME.search(cand["name"] or "") or LEGACY_BRAND.search(cand["name"] or ""):
            continue
        seen = state["checked"].get(cand["isin"])
        # "known to the public" is the verdict from before the small & mid cap tier existed: look again now
        if seen and (seen["result"] == "added" or (seen["on"] >= recheck_before and seen["result"] != "known to the public"
                                                  and not unjudged(seen, cand.get("listed"), today))):
            continue
        pool.append(cand)
    # never-checked first, recent SME listings before the rest, then the longest-unchecked
    pool.sort(key=lambda c: (c["isin"] in state["checked"], state["checked"].get(c["isin"], {}).get("on", ""),
                             -(int((c.get("listed") or "0")[-4:]) if (c.get("listed") or "")[-4:].isdigit() else 0)))
    print(f"auto-screen: {len(pool)} companies eligible to check today; budget {args.budget} pages, adding at most {args.max_add}")

    passes, fetched, outcomes = [], 0, {}
    for cand in pool:
        if fetched >= args.budget or len(passes) >= args.max_add * 3:
            break
        try:
            got = fetch_page(cand)
        except requests.RequestException as e:
            outcomes[cand["isin"]] = ("error", str(e)[:80])
            continue
        fetched += 1
        if not got:
            outcomes[cand["isin"]] = ("not on screener", "")
            continue
        code, soup = got
        p = parse(soup)
        # gates() still runs and is still recorded (gate_failures, for the honest
        # "added on request" disclosure), but no longer gatekeeps by itself --
        # moat, guidance or a PAT turnaround, any one alone, is enough. known_to_public()
        # and LEGACY_BRAND are the exceptions: they always block, on every path, before
        # the expensive annual-report fetch below -- a company that many people already
        # hold, or a famous old name however thin its current holder base, isn't hidden.
        fails, tier = gates(p)
        if LEGACY_BRAND.search(p.get("name") or cand["name"] or ""):
            outcomes[cand["isin"]] = ("legacy brand", "")
            continue
        known = known_to_public(p, tier)
        smid = False
        if known:
            # too widely held to be hidden; the small & mid cap tier has its own, looser limits
            too_big = smid_blocked(p)
            if too_big:
                outcomes[cand["isin"]] = ("too widely held", too_big)
                continue
            smid = True
            fails = [f for f in fails if f != known and not (f.startswith("market cap") and (p.get("market_cap_cr") or 0) >= CAP_MIN)]
        theme = theme_for(p)
        if not theme:
            outcomes[cand["isin"]] = ("sector", " / ".join(p.get("sector_path") or []) or "no sector")
            continue
        ev, guidance, capacity_util, product_pivot = moat_evidence(p, soup, prospectus.get(cand["isin"]))
        turned = pat_turnaround(p.get("pat_series_cr") or [])
        guidance_pct = guidance.get("pct") if guidance else None
        over_guidance = guidance_pct is not None and guidance_pct > GUIDANCE_OVER_PCT
        if smid and not ev:          # this tier is entered on a stated moat only, not on guidance or a turnaround
            outcomes[cand["isin"]] = ("small/mid cap, no moat evidence", known)
            continue
        if not (ev or turned or over_guidance or capacity_util or product_pivot):
            outcomes[cand["isin"]] = ("no moat, guidance, PAT turnaround, capacity util or product pivot",
                                       "; ".join(fails) if fails else "")
            continue
        rec = record(code, cand, p, ev, tier, theme, today, guidance, fails, capacity_util, product_pivot)
        if smid:
            rec["segment"] = "smid"
            rec["segment_note"] = f"Small & mid cap tier: {known.split(' -- ')[0]}, so not a hidden company."
        passes.append((rec, cand))
        why = ', '.join(ev) or ('PAT turnaround' if turned else
              'capacity utilisation' if capacity_util else 'product pivot' if product_pivot else f'guidance {guidance_pct}%')
        print(f"  PASS {code:<12} {rec['name'][:40]:<40} score {rec['final_score']:>5}  {theme}  [{why}]{'  [small & mid cap tier]' if smid else ''}"
              + (f"  GATES FAILED: {'; '.join(fails)}" if fails else ""))

    passes.sort(key=lambda x: -x[0]["final_score"])
    # the two tiers have separate daily allowances, so a run of well-known names never crowds out hidden ones
    hidden = [x for x in passes if x[0].get("segment") != "smid"]
    wider = [x for x in passes if x[0].get("segment") == "smid"]
    added = hidden[:args.max_add] + wider[:args.max_add_smid]
    for rec, cand in added:
        outcomes[cand["isin"]] = ("added", rec["code"])
    for rec, cand in hidden[args.max_add:] + wider[args.max_add_smid:]:
        outcomes[cand["isin"]] = ("passed, not added today", f"score {rec['final_score']}")

    counts: dict[str, int] = {}
    for result, _ in outcomes.values():
        counts[result] = counts.get(result, 0) + 1
    print(f"auto-screen: fetched {fetched} pages; " + ", ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    print(f"auto-screen: adding {len(added)}: " + (", ".join(f"{r['name']} ({r['final_score']})" for r, _ in added) or "none passed today"))

    if args.dry_run:
        return 0
    # a run where nearly every fetch failed is screener.in blocking, not a quiet day
    errors = counts.get("error", 0)
    if fetched == 0 and errors:
        print("auto-screen: every fetch failed; nothing written", file=sys.stderr)
        return 2
    for isin, (result, detail) in outcomes.items():
        if result == "passed, not added today":
            continue   # not recorded, so it is first in line tomorrow
        state["checked"][isin] = {"on": today, "result": result, **({"detail": detail} if detail else {})}
    state["runs"] = (state.get("runs", []) + [{"on": today, "fetched": fetched, **counts, "added_codes": [r["code"] for r, _ in added]}])[-60:]
    STATE.write_text(json.dumps(state, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    if added:
        companies.extend(r for r, _ in added)
        COMPANIES.write_text(json.dumps(companies, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
