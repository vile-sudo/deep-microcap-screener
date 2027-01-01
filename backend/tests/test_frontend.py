"""
Frontend checks.

The static checks need nothing but the files. The browser check opens every
page of the India and US sites in Chromium and fails on any JavaScript error;
it is skipped where Playwright is not installed:

    pip install playwright && python -m playwright install chromium
    (or set CHROMIUM_PATH to an existing chrome/chromium binary)
"""
import os
import re
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

from conftest import BACKEND, FRONTEND, TEST_ENV

PAGES = ["index.html", "us.html", "login.html", "privacy.html"]
INDIA_NAV = ["companies", "market", "filters", "gallery", "reports", "rescal", "rpv", "ipor",
             "sectors", "sstrength", "deals", "news", "overview"]


@pytest.mark.parametrize("page", PAGES)
def test_static_files_exist(page):
    html = (FRONTEND / page).read_text(encoding="utf-8")
    refs = re.findall(r'(?:src|href)="/static/([^"?#]+)', html)
    refs = [r for r in refs if r not in ("app.js", "style.css")]      # joined on request (see test_app_bundle.py)
    missing = [r for r in refs if not (FRONTEND / "static" / r).exists()]
    assert not missing, f"{page} points at files that do not exist: {missing}"


@pytest.mark.parametrize("page", ["index.html", "us.html"])
def test_no_duplicate_ids(page):
    ids = re.findall(r'\sid="([^"]+)"', (FRONTEND / page).read_text(encoding="utf-8"))
    dup = sorted({i for i in ids if ids.count(i) > 1})
    assert not dup, f"{page} uses these ids more than once: {dup}"


def test_india_nav_buttons_exist():
    html = (FRONTEND / "index.html").read_text(encoding="utf-8")
    for name in INDIA_NAV:
        assert f'id="{name}-link"' in html, f"nav button #{name}-link is gone"


def test_dark_css_is_up_to_date(tmp_path):
    """dark.css is generated from style.css; a style change without a rebuild leaves dark mode stale."""
    tool = FRONTEND / "tools" / "build_dark_css.py"
    target = FRONTEND / "static" / "dark.css"
    before = target.read_bytes()
    try:
        subprocess.run([sys.executable, str(tool)], check=True, capture_output=True, cwd=FRONTEND.parent)
        after = target.read_bytes()
    finally:
        target.write_bytes(before)
    assert before.replace(b"\r\n", b"\n") == after.replace(b"\r\n", b"\n"), \
        "dark.css is out of date: run  python frontend/tools/build_dark_css.py"


# --- in a real browser -------------------------------------------------------

def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def site():
    """The app on a local port, with background jobs off so it changes no data file."""
    port = _free_port()
    env = {**os.environ, **TEST_ENV, "PYTHONIOENCODING": "utf-8"}
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)],
                            cwd=BACKEND, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    try:
        for _ in range(120):
            try:
                urllib.request.urlopen(base + "/healthz", timeout=2)
                break
            except OSError:
                time.sleep(0.5)
        else:
            pytest.fail("the app did not start")
        yield base
    finally:
        proc.terminate()
        proc.wait(timeout=20)


@pytest.fixture(scope="module")
def browser():
    sync_api = pytest.importorskip("playwright.sync_api", reason="Playwright is not installed")
    with sync_api.sync_playwright() as pw:
        try:
            b = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
        except Exception as e:  # noqa: BLE001
            pytest.skip(f"no Chromium to run: {str(e).splitlines()[0]}")
        yield b
        b.close()


def _open(browser, url):
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # The browser itself is not network-blocked; keep it to this server so a page
    # never waits on (or depends on) an outside host.
    page.route("**/*", lambda route: route.continue_() if "127.0.0.1" in route.request.url else route.abort())
    page.goto(url, wait_until="load")
    return page, errors


def test_india_site_opens_every_page(site, browser):
    page, errors = _open(browser, site + "/")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    # The menu shows one section's pages at a time, so open the section first.
    for name in INDIA_NAV + ["watchlist"]:
        section = page.get_attribute(f"#{name}-link", "data-sec")
        assert section, f"nav button #{name}-link belongs to no section"
        page.click(f".nav-sec[data-sec='{section}']")
        page.click(f"#{name}-link")
        page.wait_for_timeout(1500)
        assert not errors, f"JavaScript error after opening '{name}': {errors}"
        assert page.locator(".nav-tabs .side-link.active").count() == 1, f"'{name}' did not light up exactly one menu button"
    page.click(".nav-sec[data-sec='today']")
    assert page.locator("body").get_attribute("data-view") == "overview"
    page.close()


def test_us_site_opens_every_tab(site, browser):
    page, errors = _open(browser, site + "/us")
    page.wait_for_timeout(3000)
    tabs = page.locator("[data-ustab]")
    assert tabs.count() >= 5
    for i in range(tabs.count()):
        tabs.nth(i).click()
        page.wait_for_timeout(1000)
        assert not errors, f"JavaScript error on US tab {i}: {errors}"
    page.close()


def test_login_page_opens(site, browser):
    page, errors = _open(browser, site + "/login")
    page.wait_for_timeout(500)
    assert not errors, errors
    page.close()


def test_company_page_leads_with_the_research(site, browser):
    """The company page shows the board's own research card, and "On the board" beside a name opens it."""
    page, errors = _open(browser, site + "/#v=company&c=VIMTALABS")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector(".cp-research", timeout=30000)
    assert "Our research" in page.inner_text(".cp-research")
    assert page.locator(".cp-research .cp-notes > div").count() >= 1

    page.click(".nav-sec[data-sec='today']")     # a company page sits under Discover
    page.click("#deals-link")
    page.wait_for_selector("#dl-board", timeout=20000)
    page.click("#dl-board")                      # board companies only, so a badge is on screen
    badge = page.locator("a.mv-onboard:visible").first
    badge.wait_for(timeout=20000)
    code = badge.get_attribute("data-co")
    badge.click()
    page.wait_for_selector(".cp-head h2", timeout=20000)
    assert page.locator("body").get_attribute("data-view") == "company"
    assert f"c={code}" in page.evaluate("location.hash")
    assert not errors, errors
    page.close()


def test_overview_shows_what_changed(site, browser):
    """The Overview opens with the Today feed: one row per company, each opening its company page."""
    page, errors = _open(browser, site + "/")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector(".td-row", timeout=30000)
    assert 1 <= page.locator(".td-row").count() <= 10
    assert page.locator(".td-row .td-ev").count() >= page.locator(".td-row").count()
    code = page.locator(".td-name").first.get_attribute("data-co")
    page.select_option("#td-days", "7")
    page.wait_for_timeout(1500)
    assert page.locator(".td-row").count() >= 1
    page.locator(f'.td-name[data-co="{code}"], .td-name').first.click()
    page.wait_for_selector(".cp-head h2", timeout=20000)
    assert page.locator("body").get_attribute("data-view") == "company"
    assert not errors, errors
    page.close()


def test_small_and_mid_cap_tier_filter(site, browser):
    """The Screens page can narrow the board to the small & mid cap tier, and every row left carries its label."""
    page, errors = _open(browser, site + "/#v=filters")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector('[data-tg=\"smid\"]').click()")
    page.wait_for_selector("a.nm", timeout=30000)
    rows, tagged = page.locator("a.nm").count(), page.locator(".smid-tag").count()
    assert 0 < rows and rows == tagged, f"{rows} rows, {tagged} carry the tier label"
    assert page.locator("[data-tg='smid'].on").count() == 1
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_promoters_buying_repeatedly(site, browser):
    """Deals -> Insider Trading lists the companies whose promoters keep buying, date-wise, and opens one's trades."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    page.click("#in-prom")
    page.wait_for_selector(".in-prom-row", timeout=30000)
    days = "() => [...document.querySelectorAll('.in-prom-row td:nth-child(4)')].map(td => +td.textContent)"
    assert min(page.evaluate(days)) >= 3
    # latest buying first, under one heading per date
    heads = page.evaluate("() => [...document.querySelectorAll('.in-prom-day td')].map(td => Date.parse(td.firstChild.textContent.replace('Last bought on ', '')))")
    assert len(heads) > 1 and heads == sorted(heads, reverse=True) and len(set(heads)) == len(heads), heads
    assert page.locator(".in-prom-row").count() == sum(page.evaluate("() => [...document.querySelectorAll('.in-prom-day span')].map(s => parseInt(s.textContent.replace(/\\D+/, '')))"))
    page.click("#in-th-days")
    got = page.evaluate(days)
    assert page.locator(".in-prom-day").count() > 1                   # ranked inside each date, the dates stay
    page.click("#in-th-when"); page.click("#in-th-when")              # no date grouping: one ranking
    got = page.evaluate("() => [...document.querySelectorAll('.in-prom-row td:nth-child(4)')].map(td => +td.textContent)")
    assert got == sorted(got, reverse=True) and not page.locator(".in-prom-day").count(), got
    assert not page.locator("#in-date").is_visible() and not page.locator("#in-cat").is_visible()
    symbol = page.locator(".in-prom-row .mv-tick").first.inner_text()
    page.locator(".in-prom-row [data-in-prom]").first.click()
    page.wait_for_selector("#in-body table", timeout=30000)
    assert page.input_value("#in-q") == symbol and not page.locator(".in-prom-row").count()
    assert page.locator("#in-date").is_visible() and page.input_value("#in-sort") == "date"
    shown = page.evaluate("() => [...document.querySelectorAll('#in-body tbody .mv-tick')].map(b => b.textContent)")
    assert shown and symbol in shown, shown
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_value_filter(site, browser):
    """The value buttons keep only trades, or promoter-buying companies, at or above the chosen ₹ cr."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    num = "sel => [...document.querySelectorAll(sel)].map(td => parseFloat(td.textContent.replace(/,/g, '')))"
    everything = page.locator("#in-body tbody tr").count()
    page.select_option("#in-val", "5")
    trades = page.evaluate(num, "#in-body tbody td:nth-child(8)")
    assert trades and min(trades) >= 5 and len(trades) < everything, (len(trades), everything)
    assert page.input_value("#in-val") == "5"
    page.click("#in-prom")
    page.wait_for_selector(".in-prom-row", timeout=30000)
    kept = page.evaluate(num, ".in-prom-row td:nth-child(7)")
    assert kept and min(kept) >= 5
    page.select_option("#in-val", "0")
    assert page.locator(".in-prom-row").count() > len(kept)
    groups = """n => { const out = []; document.querySelectorAll('#in-body tbody tr').forEach(tr => {
        if (tr.classList.contains('in-prom-day')) out.push([]);
        else out[out.length - 1].push(parseFloat(tr.children[n].textContent.replace(/,/g, ''))); }); return out; }"""
    days = page.locator(".in-prom-day").count()
    page.click("#in-th-val")                                          # the Value heading ranks inside each date
    by_day = page.evaluate(groups, 6)
    assert page.input_value("#in-sort") == "value" and len(by_day) == days > 1
    assert all(g == sorted(g, reverse=True) for g in by_day) and any(len(g) > 1 for g in by_day)
    page.click("#in-th-when"); page.click("#in-th-when")              # oldest first, then no date grouping
    got = page.evaluate(num, ".in-prom-row td:nth-child(7)")
    assert got == sorted(got, reverse=True) and not page.locator(".in-prom-day").count()
    assert page.input_value("#in-sort") == "value"
    page.click("#in-th-when")                                         # the dates come back and the value ranking stays
    assert page.input_value("#in-sort") == "value" and page.locator(".in-prom-day").count() == days
    page.click("#in-th-val")
    assert page.input_value("#in-sort") == "date" and page.locator(".in-prom-day").count() == days
    page.select_option("#in-val", "25")
    page.click("#in-clear")
    assert page.input_value("#in-val") == "0" and not page.locator(".in-prom-row").count()
    page.select_option("#in-period", "3m")                            # the history has no value filter
    assert not page.locator("#in-val").is_visible()
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_bought_on_filter(site, browser):
    """The Bought buttons keep the companies whose promoters last bought recently; the heading flips the order."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    assert not page.locator("#in-when").is_visible()                  # only on the promoter summary
    page.click("#in-prom")
    page.wait_for_selector(".in-prom-row", timeout=30000)
    heads = "() => [...document.querySelectorAll('.in-prom-day td')].map(td => Date.parse(td.firstChild.textContent.replace('Last bought on ', '')))"
    everything, all_days = page.locator(".in-prom-row").count(), page.evaluate(heads)
    page.select_option("#in-when", "1")
    assert page.evaluate(heads) == [max(all_days)] and 0 < page.locator(".in-prom-row").count() < everything
    page.select_option("#in-when", "0")
    page.click("#in-th-when")                                         # oldest buying first
    assert page.evaluate(heads) == sorted(all_days)
    page.click("#in-th-when"); page.click("#in-th-when")              # off, then latest first again
    assert page.evaluate(heads) == sorted(all_days, reverse=True)
    assert not page.locator("#in-sort").is_visible()                  # the headings do the sorting here
    page.click("#in-th-val")                                          # ranking by value keeps the date order
    assert page.evaluate(heads) == sorted(all_days, reverse=True)
    page.click("#in-th-when")
    assert page.input_value("#in-sort") == "value" and page.evaluate(heads) == sorted(all_days)
    page.click("#in-th-when")                                         # third click: no date grouping
    assert not page.locator(".in-prom-day").count()
    page.click("#in-th-when")                                         # one more click puts the dates back
    assert page.evaluate(heads) == sorted(all_days, reverse=True)
    page.select_option("#in-when", "7")
    week = page.evaluate(heads)
    assert all(d >= max(all_days) - 40 * 86400000 for d in week) and len(week) <= len(all_days)
    page.click("#in-clear")
    assert page.input_value("#in-when") == "0" and not page.locator("#in-when").is_visible()
    assert not page.locator("#in-dpct").is_visible()
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_filters_fit_one_line(site, browser):
    """Insider Trading: the filter bar is a single line and the table needs no sideways scrolling."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    tops = """() => [...document.querySelector('#dltab-ins .mv-toolbar').children].filter(e => e.offsetParent)
                 .map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })"""
    fits = "() => { const w = document.querySelector('#in-body .mv-tablewrap'); return w.scrollWidth <= w.clientWidth + 1; }"
    inside = "() => { const b = document.querySelector('#dltab-ins .mv-toolbar').getBoundingClientRect(); return b.right <= document.documentElement.clientWidth; }"
    for view in ("trades", "promoters"):
        if view == "promoters":
            page.click("#in-prom")
            page.wait_for_selector(".in-prom-row", timeout=30000)
        got = page.evaluate(tops)
        assert len(got) >= 6 and max(got) - min(got) <= 4, (view, got)
        assert page.evaluate(inside), view
        assert page.evaluate(fits), f"{view}: the table is wider than the page"
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_how_the_shares_changed_hands(site, browser):
    """Each insider trade says how the shares changed hands, and the list can be narrowed to market purchases."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    how = "() => [...document.querySelectorAll('#in-body tbody td.in-how')].map(td => td.firstChild.textContent)"
    everything = page.evaluate(how)
    assert len(set(everything)) > 3 and "Market Purchase" in everything
    assert page.locator("#in-mode option").nth(1).get_attribute("value") == "Market Purchase"      # the commonest first
    page.select_option("#in-mode", "Market Purchase")
    got = page.evaluate(how)
    assert got and set(got) == {"Market Purchase"} and len(got) < len(everything)
    page.click("#in-clear")
    assert page.input_value("#in-mode") == "" and len(page.evaluate(how)) == len(everything)
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_share_of_delivery(site, browser):
    """Market trades say what share of the day's NSE delivery they were; the promoter list totals and sorts it."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    page.select_option("#in-mode", "Market Purchase")
    notes = page.evaluate("() => [...document.querySelectorAll('#in-body .in-dlv')].map(e => e.textContent)")
    assert len(notes) > 100 and all(n.endswith("of the day's delivery") or (n.startswith("Day's delivery ") and n.endswith("% of volume")) for n in notes), notes[:3]
    assert sum(n.startswith("Day's delivery") for n in notes) > 100
    import re
    assert all(re.fullmatch(r"Day's delivery [\d,]+ sh · \d+% of volume", n) for n in notes if n.startswith("Day's")), notes[:4]
    page.select_option("#in-mode", "Gift")
    assert page.locator("#in-body tbody tr").count() and not page.locator("#in-body .in-dlv").count()
    page.click("#in-clear")
    page.click("#in-prom")
    page.wait_for_selector(".in-prom-row", timeout=30000)
    cells = "() => [...document.querySelectorAll('.in-prom-row .in-prom-dlv')].map(td => td.textContent)"
    got = page.evaluate(cells)
    assert sum(c != "—" for c in got) > len(got) * 0.8, got[:10]
    pcts = page.evaluate("() => [...document.querySelectorAll('.in-prom-day-pct')].map(td => td.textContent)")
    assert len(pcts) == len(got) and sum(p != "—" for p in pcts) > len(pcts) * 0.8      # the day's delivery percent
    assert all(0 < int(p.rstrip("%")) <= 100 for p in pcts if p != "—"), pcts[:10]
    page.select_option("#in-dpct", "50")                              # the delivery % filter
    kept = page.evaluate("() => [...document.querySelectorAll('.in-prom-day-pct')].map(td => parseInt(td.textContent))")
    assert 0 < len(kept) < len(pcts) and min(kept) >= 50, kept
    page.click("#in-th-day")                                          # its heading ranks inside each date
    assert page.input_value("#in-sort") == "daypct"
    by_day = page.evaluate("""() => { const out = []; document.querySelectorAll('#in-body tbody tr').forEach(tr => {
        if (tr.classList.contains('in-prom-day')) out.push([]);
        else out[out.length - 1].push(parseInt(tr.querySelector('.in-prom-day-pct').textContent)); }); return out; }""")
    assert len(by_day) > 1 and all(g == sorted(g, reverse=True) for g in by_day), by_day[:4]
    page.click("#in-th-day")
    assert page.input_value("#in-sort") == "date"
    page.select_option("#in-dpct", "0")
    assert page.locator(".in-prom-row").count() == len(pcts)
    page.select_option("#in-bdays", "5")                              # the buying-days filter and heading
    nd = "() => [...document.querySelectorAll('.in-prom-row td:nth-child(4)')].map(td => +td.textContent)"
    five = page.evaluate(nd)
    assert 0 < len(five) < len(pcts) and min(five) >= 5, five
    page.click("#in-th-days")
    assert page.input_value("#in-sort") == "days"
    page.click("#in-th-when"); page.click("#in-th-when")              # no date grouping: one ranking
    got_days = page.evaluate(nd)
    assert got_days == sorted(got_days, reverse=True) and len(got_days) == len(five)
    page.click("#in-th-when"); page.click("#in-th-days")
    assert page.input_value("#in-sort") == "date" and page.locator(".in-prom-day").count() > 1
    page.select_option("#in-bdays", "0")
    assert page.locator(".in-prom-row").count() == len(pcts)
    page.select_option("#in-qty", "100000")                           # the quantity filter and heading
    nq = "() => [...document.querySelectorAll('.in-prom-row td:nth-child(6)')].map(td => +td.textContent.replace(/,/g, ''))"
    big = page.evaluate(nq)
    assert 0 < len(big) < len(pcts) and min(big) >= 100000, big
    page.click("#in-th-qty")
    assert page.input_value("#in-sort") == "qty"
    page.click("#in-th-when"); page.click("#in-th-when")              # no date grouping: one ranking
    ranked = page.evaluate(nq)
    assert ranked == sorted(ranked, reverse=True) and len(ranked) == len(big)
    page.click("#in-th-when"); page.click("#in-th-qty")
    assert page.input_value("#in-sort") == "date" and page.locator(".in-prom-day").count() > 1
    page.select_option("#in-qty", "0")
    assert page.locator(".in-prom-row").count() == len(pcts)
    np_ = """() => [...document.querySelectorAll('.in-prom-row td:nth-child(3)')].map(td => {
        const more = td.textContent.match(/\\+(\\d+) more/); return more ? 2 + +more[1] : td.textContent.split(', ').length; })"""
    page.select_option("#in-ppl", "2")                                # the number-of-promoters filter and heading
    many = page.locator(".in-prom-row").count()
    page.select_option("#in-ppl", "1")
    one = page.locator(".in-prom-row").count()
    assert many and one and many + one == len(pcts), (many, one, len(pcts))
    page.select_option("#in-ppl", "3")
    assert page.locator(".in-prom-row").count() <= many and all("more" in t for t in page.locator(".in-prom-row td:nth-child(3)").all_inner_texts())
    page.select_option("#in-ppl", "0")
    page.click("#in-th-ppl")
    assert page.input_value("#in-sort") == "ppl"
    page.click("#in-th-ppl")
    assert page.input_value("#in-sort") == "date" and page.locator(".in-prom-row").count() == len(pcts)
    page.click("#in-th-name")                                         # the Company heading: A to Z
    assert page.input_value("#in-sort") == "name" and page.locator(".in-prom-day").count() > 1
    page.click("#in-th-when"); page.click("#in-th-when")              # no date grouping: one list
    syms = page.locator(".in-prom-row .mv-tick").all_inner_texts()
    assert len(syms) == len(pcts) and syms == sorted(syms, key=str.upper) or syms == sorted(syms), syms[:8]
    page.click("#in-th-when"); page.click("#in-th-name")
    assert page.input_value("#in-sort") == "date"
    page.select_option("#in-odlv", "25")                              # the share-of-delivery filter
    share = [c for c in page.evaluate(cells)]
    assert 0 < len(share) < len(pcts) and all(c.startswith("over") or float(c.rstrip("%")) >= 25 for c in share), share
    page.click("#in-clear")
    assert page.input_value("#in-odlv") == "0" and not page.locator("#in-odlv").is_visible()
    assert page.input_value("#in-bdays") == "0" and not page.locator("#in-bdays").is_visible()
    assert page.input_value("#in-qty") == "0" and not page.locator("#in-qty").is_visible()
    assert page.input_value("#in-ppl") == "0" and not page.locator("#in-ppl").is_visible()
    page.click("#in-prom")
    page.wait_for_selector(".in-prom-row", timeout=30000)
    assert page.locator(".in-prom-row").count() == len(pcts)
    page.click("#in-th-dlv")
    assert page.input_value("#in-sort") == "dlv" and page.locator(".in-prom-day").count() > 1
    page.click("#in-th-when"); page.click("#in-th-when")              # no date grouping: one ranking for the whole list
    assert not page.locator(".in-prom-day").count()
    def num(c):
        return 101.0 if c.startswith("over") else 0.05 if c.startswith("under") else -1.0 if c == "—" else float(c.rstrip("%"))
    ordered = [num(c) for c in page.evaluate(cells)]
    assert ordered == sorted(ordered, reverse=True), ordered[:12]
    page.click("#in-th-dlv")
    assert page.input_value("#in-sort") == "date"
    page.click("#in-prom")                                             # leaving the summary drops its sort choices
    assert page.locator("#in-sort option").count() == 2
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_insider_starred_companies_are_followed(site, browser):
    """A star keeps a company in a panel of its own, and trades filed since the last visit are flagged as new."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    page.click("#in-prom")
    page.wait_for_selector(".in-prom-row", timeout=30000)
    assert not page.locator("#in-starred").count()
    symbol = page.locator(".in-prom-row .mv-tick").first.inner_text()
    page.locator(".in-prom-row [data-in-star]").first.click()
    page.wait_for_selector("#in-starred [data-in-card]", timeout=30000)
    assert page.locator("#in-starred [data-in-card]").get_attribute("data-in-card") == symbol
    assert page.locator(".in-prom-row .al-star.on").count() == 1 and page.locator("#in-starred li").count() >= 1
    assert not page.locator("#in-starred .upd-new").count()           # nothing is new the moment it is starred
    check = page.locator("#in-starred [data-in-card] .in-w-check")     # the promoter-selling check, one verdict a card
    assert check.count() == 1 and ("Promoter selling" in check.inner_text()) == (page.locator("#in-starred .in-w-card.psell").count() == 1)
    assert "Promoter selling" in check.inner_text() or "No promoter selling" in check.inner_text()
    saved = page.evaluate("() => JSON.parse(localStorage.getItem('dms.inwatch'))")
    assert saved["syms"] == [symbol] and saved["seen"], saved
    # a later visit, with filings that arrived in between
    page.evaluate("s => localStorage.setItem('dms.inwatch', JSON.stringify({syms: [s], seen: '2026-01-01T00:00:00'}))", symbol)
    page.goto(site + "/", wait_until="load")
    page.reload(wait_until="load")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector("#deals-badge:not([hidden])", state="attached", timeout=30000)
    fresh = int(page.locator("#deals-badge").text_content())
    assert fresh >= 1
    page.evaluate("document.getElementById('deals-link').click()")
    page.evaluate("document.querySelector(\"[data-dltab='ins']\").click()")
    page.wait_for_selector("#in-body table", timeout=30000)
    assert page.locator("#in-prom-new").text_content() == f"{fresh} new"
    page.click("#in-prom")
    page.wait_for_selector("#in-starred .upd-new", timeout=30000)
    assert page.locator("#in-starred .in-w-head .upd-new").inner_text() == f"{fresh} new"
    assert page.locator("#deals-badge").is_hidden()                    # seen now
    page.locator("#in-starred [data-in-star]").click()                 # un-star: the panel goes
    page.wait_for_selector("#in-starred", state="detached", timeout=30000)
    assert page.evaluate("() => JSON.parse(localStorage.getItem('dms.inwatch')).syms") == []
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_overview_my_watchlist_today(site, browser):
    """Above the tiles: a hint while nothing is starred, then the starred companies with what happened to them."""
    page, errors = _open(browser, site + "/")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector(".td-row", timeout=30000)
    assert page.locator("#ov-mine.mw-none").is_visible()
    code = page.locator("#ov-today .td-name").first.get_attribute("data-co")
    page.evaluate("c => localStorage.setItem('dms.watch', JSON.stringify([c]))", code)
    page.reload(wait_until="load")
    page.wait_for_selector("#ov-mine .mw-row", timeout=60000)
    assert page.locator("#ov-mine h3").inner_text() == "My watchlist today"
    assert page.locator("#ov-mine .mw-row").count() == 1
    assert page.locator("#ov-mine .mw-row .td-ev").count() >= 1
    assert page.locator("#ov-mine .td-name").get_attribute("data-co") == code
    page.locator(".tile").first.click()            # a tile's company list replaces the panels
    page.wait_for_selector("#ov-mine", state="hidden", timeout=15000)
    assert not errors, errors
    page.close()


def test_compare_companies_side_by_side(site, browser):
    """A company page's Compare opens the picker with that company; a second is added by search, then removed."""
    page, errors = _open(browser, site + "/")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector(".td-row", timeout=30000)
    names = page.evaluate("() => [...document.querySelectorAll('#ov-today .td-name')].map(a => a.textContent.replace('★', '').trim())")
    page.locator("#ov-today .td-name").first.click()
    page.wait_for_selector("#cp-cmp", timeout=20000)
    page.click("#cp-cmp")
    page.wait_for_selector(".cmp thead th a")
    assert page.locator(".cmp thead th a").count() == 1
    other = next(n for n in names[1:] if n != names[0])
    page.fill("#cmp-q", other[:6])
    page.wait_for_selector("#cmp-hits button")
    page.press("#cmp-q", "Enter")
    page.wait_for_function("document.querySelectorAll('.cmp thead th a').length === 2")
    assert page.locator(".cmp tr.cmp-grp").count() >= 5
    assert page.locator(".cmp tbody tr").count() > 20
    codes = page.evaluate("() => [...document.querySelectorAll('.cmp thead th a')].map(a => a.dataset.co)")
    assert page.locator("#cmp-link").is_visible()
    page.locator(".cmp-x").first.click()
    assert page.locator(".cmp thead th a").count() == 1
    assert not page.locator("#cmp-link").count()          # nothing to share with one company
    assert not errors, errors
    page.close()
    # a shared link reopens the same comparison
    page, errors = _open(browser, site + "/#cmp=" + ",".join(codes))
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector(".cmp thead th a", timeout=30000)
    assert page.evaluate("() => [...document.querySelectorAll('.cmp thead th a')].map(a => a.dataset.co)") == codes
    assert not errors, errors
    page.close()


def test_deals_columns_sort_and_filter(site, browser):
    """Deals: every column heading sorts, each client carries who it is, and the new boxes filter."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#dl-body table", timeout=60000)
    assert page.locator("#dl-body th [data-dls]").count() == 8
    col = "(n) => [...document.querySelectorAll('#dl-body tbody tr td:nth-child(' + n + ')')].map(td => td.firstChild.textContent.trim())"
    num = lambda n: [float(x.replace(",", "").replace("₹", "")) for x in page.evaluate(col, n)]
    assert num(8) == sorted(num(8), reverse=True)                     # opens on biggest value
    page.click("[data-dls='qty']")
    assert num(6) == sorted(num(6), reverse=True)
    page.click("[data-dls='qty']")                                    # again: the other way round
    assert num(6) == sorted(num(6))
    page.click("[data-dls='price']")
    assert num(7) == sorted(num(7), reverse=True)
    page.click("[data-dls='company']")
    names = page.evaluate("() => [...document.querySelectorAll('#dl-body tbody .mv-tick')].map(b => b.textContent)")
    assert names == sorted(names)
    page.click("[data-dls='date']")
    days = page.evaluate("() => [...document.querySelectorAll('#dl-body tbody tr td:first-child')].map(td => Date.parse(td.textContent))")
    assert days == sorted(days, reverse=True)
    # who each client is, and the filter on it
    assert page.locator("#dl-body .dl-who").count() > 0
    page.select_option("#dl-who", "mf")
    page.wait_for_function("() => document.querySelectorAll('#dl-body tbody tr').length > 0")
    who = page.evaluate("() => [...document.querySelectorAll('#dl-body tbody tr')].map(tr => (tr.querySelector('.dl-who') || {}).textContent)")
    assert who and set(who) == {"Mutual fund"}, set(who)
    page.select_option("#dl-who", "")
    page.select_option("#dl-val", "10")
    assert min(num(8)) >= 10
    page.select_option("#dl-qty", "1000000")
    assert min(num(6)) >= 1_000_000
    page.select_option("#dl-price", "100")
    assert all(100 <= p < 500 for p in num(7))
    page.click("#dl-clear")
    assert page.input_value("#dl-val") == "" and num(8) == sorted(num(8), reverse=True)
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_announcement_columns_sort(site, browser):
    """Deals -> Announcements: every column heading sorts, and a second click reverses it."""
    page, errors = _open(browser, site + "/#v=deals")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.evaluate("document.querySelector(\"[data-dltab='ann']\").click()")
    page.wait_for_selector("#an-body table", timeout=30000)
    assert page.locator("#an-body th [data-ans]").count() == 4
    col = "(n) => [...document.querySelectorAll('#an-body tbody tr td:nth-child(' + n + ')')].map(td => (n === 1 ? Date.parse(td.textContent) : n === 2 ? td.querySelector('.mv-tick').textContent : td.querySelector('.an-cat').textContent))"
    assert page.evaluate(col, 1) == sorted(page.evaluate(col, 1), reverse=True)        # opens on latest first
    page.click("[data-ans='date']")
    assert page.evaluate(col, 1) == sorted(page.evaluate(col, 1))
    page.click("[data-ans='company']")
    assert page.evaluate(col, 2) == sorted(page.evaluate(col, 2)) and page.input_value("#an-sort") == "company"
    page.click("[data-ans='company']")
    assert page.evaluate(col, 2) == sorted(page.evaluate(col, 2), reverse=True)
    page.click("[data-ans='category']")
    assert page.evaluate(col, 3) == sorted(page.evaluate(col, 3))
    page.click("[data-ans='summary']")
    texts = page.evaluate("() => [...document.querySelectorAll('#an-body tbody .an-summary')].map(td => td.textContent.replace(' ↗', '').trim().toLowerCase())")
    assert texts == sorted(texts)
    page.click("#an-clear")
    assert page.input_value("#an-sort") == "date" and page.evaluate(col, 1) == sorted(page.evaluate(col, 1), reverse=True)
    assert not errors, f"JavaScript errors: {errors}"
    page.close()


def test_company_order_flow_tab(site, browser):
    """A company's Order flow tab: the live order book, the recorded footprint and the day-by-day record
    (answers stubbed here -- the real ones need Zerodha), and a visitor who may not see it gets no tab."""
    import json
    import urllib.request
    code = json.load(urllib.request.urlopen(site + "/api/companies"))[0]["code"]
    bars, px = {}, 100.0
    for i in range(20):                                   # 09:15 .. 10:50
        t = f"{9 + (15 + 5 * i) // 60:02d}:{(15 + 5 * i) % 60:02d}"
        o, px = px, round(px + (0.1 if i % 3 else -0.05), 2)
        bars[t] = {"o": o, "h": max(o, px), "l": min(o, px), "c": px, "v": 500, "buy": 300, "sell": 200,
                   "lv": {f"{o:.2f}": [200, 0], f"{px:.2f}": [0, 300]}}
    summary = {"date": "2026-12-31", "buy": 6000, "sell": 4000, "delta": 2000, "recorded": 10000, "volume": 12000,
               "close": px, "prev_close": 99.0, "bars": 20, "tbq": 5000, "tsq": 7000}
    day = {"code": code, "date": "2026-12-31", "summary": summary, "bars": bars, "depth": [], "last": None}
    depth = {"status": "live", "code": code, "symbol": "TESTCO", "exchange": "NSE", "market_open": False, "as_of": "15:30:00",
             "ltp": 101.5, "ltq": 1, "ltt": "15:29", "atp": 100.9, "vol": 12000, "tbq": 5000, "tsq": 7000, "open": 100.0,
             "high": 102.0, "low": 99.5, "prev_close": 99.0, "lower_circuit": 89.1, "upper_circuit": 108.9,
             "bids": [[101.45 - i / 100, 50 + i, 1] for i in range(5)], "asks": [[101.55 + i / 100, 60 + i, 2] for i in range(5)]}
    state = {"allowed": True}

    def handle(route):
        url = route.request.url
        if "127.0.0.1" not in url:
            return route.abort()
        if "/api/orderflow/status" in url:
            return route.fulfill(json={"allowed": state["allowed"]})
        if "/api/orderflow/depth" in url:
            return route.fulfill(json=depth)
        if "/api/orderflow/day" in url:
            older = "date=2026-12-30" in url
            return route.fulfill(json={"days": ["2026-12-30", "2026-12-31"], "recording": False,
                                       "history": [summary, {**summary, "date": "2026-12-30", "delta": -900}],
                                       "day": {**day, "date": "2026-12-30", "bars": dict(list(bars.items())[:3])} if older else day})
        return route.continue_()

    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", handle)
    page.goto(f"{site}/#v=company&c={code}&ct=orderflow", wait_until="load")
    page.wait_for_selector(".of-fp", timeout=60000)
    assert page.locator(".cp-tabs [data-cpt='orderflow'].on").count() == 1
    assert page.locator(".of-book tbody tr").count() == 10 and "101.50" in page.inner_text(".of-head")
    assert "5,000" in page.inner_text(".of-book:not(.of-sell) tfoot") and "7,000" in page.inner_text(".of-sell tfoot")
    heads = lambda: page.evaluate("() => [...document.querySelectorAll('.of-fp thead th')].slice(1).map(th => th.textContent)")  # noqa: E731
    assert len(heads()) == 12 and heads()[-1] == "10:50"                      # opens on the latest bars
    assert page.is_disabled("[data-of-step='1']")
    page.click("[data-of-step='-1']")
    assert heads()[-1] == "10:20" and not page.is_disabled("[data-of-step='1']")
    page.click("[data-of-step='-1']")
    assert heads()[0] == "09:15" and page.is_disabled("[data-of-step='-1']")
    assert "+100" in page.inner_text(".of-fp tfoot .of-delta")                # 300 bought, 200 sold in every bar
    assert page.evaluate("() => { const w=document.querySelector('.of-wrap'); return w.scrollWidth <= w.clientWidth + 1; }")
    assert page.locator(".of-hist tbody tr").count() == 2
    page.click(".of-hist tbody tr[data-of-day='2026-12-30']")
    page.wait_for_function("document.querySelectorAll('.of-fp thead th').length === 4")
    assert page.input_value("#of-date") == "2026-12-30"
    assert not errors, f"JavaScript errors: {errors}"
    page.close()

    state["allowed"] = False                                                  # a member: no tab, and the address falls back
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", handle)
    page.goto(f"{site}/#v=company&c={code}&ct=orderflow", wait_until="load")
    page.wait_for_selector(".cp-tabs", timeout=60000)
    page.wait_for_timeout(800)
    assert page.locator(".cp-tabs [data-cpt='orderflow']").count() == 0 and page.locator(".of-card").count() == 0
    assert not errors, f"JavaScript errors: {errors}"
    page.close()
