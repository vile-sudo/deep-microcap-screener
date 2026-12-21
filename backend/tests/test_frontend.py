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
             "sectors", "sstrength", "mpulse", "deals", "news", "overview"]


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


def test_marginpulse_page(site, browser):
    """MarginPulse opens on the Master sheet, laid out as the workbook is; its other tabs each show a table."""
    page, errors = _open(browser, site + "/#v=mpulse")
    page.wait_for_selector("#ds-splash", state="detached", timeout=60000)
    page.wait_for_selector(".mpu-table tbody tr", timeout=30000)
    assert page.locator("#mpulse-link.active").count() == 1
    assert page.locator(".mpu-kpi").count() >= 4
    assert "MTF as of" in page.inner_text("#mpu-asof")
    heads = [h.split("(")[0].strip(" ▲▼") for h in page.locator(".mpu-xl thead th").all_inner_texts()]
    assert heads == ["Symbol", "Company", "ISIN", "Total issued shares", "MTF pledged shares", "MTF pledged chg %",
                     "MTF pledged chg %", "MTF pledged chg %", "% of issued shares pledged now",
                     "% of issued shares pledged 2 days earlier", "% of issued shares pledged 3 days earlier",
                     "% of issued shares pledged 5 days earlier"], heads
    assert page.locator(".mpu-table tbody tr").count() > 500          # every stock, no "show all" step
    symbols = page.locator(".mpu-table tbody td:first-child").all_inner_texts()
    assert symbols == sorted(symbols), "the Master sheet is not in symbol order"
    assert not page.locator("#mpu-sit").is_visible()      # the swing screen's filters stay off the sheet
    page.click("th[data-mpusort='chg3']")
    assert page.locator("th[data-mpusort='chg3']").get_attribute("aria-sort") == "descending"
    page.fill("#mpu-q", "RELIANCE")
    page.wait_for_timeout(400)
    assert "RELIANCE" in page.inner_text(".mpu-table tbody tr:first-child")
    page.fill("#mpu-q", "")
    page.click("[data-mputab='swing']")
    assert "mp=swing" in page.evaluate("location.hash")
    assert page.locator("#mpu-sit").is_visible()
    hidden = page.locator(".mpu-table tbody tr").count()
    page.click("[data-mpuon='size']")            # small positions back in
    page.click("#mpu-more")
    assert page.locator(".mpu-table tbody tr").count() > max(hidden, 500)
    page.click("[data-mputab='report']")
    assert page.locator(".mpu-table tbody tr").count() > 100
    assert "mp=report" in page.evaluate("location.hash")
    assert not page.locator("#mpu-sit").is_visible()      # the report has no stock filters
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
    assert not page.locator("#ov-mine").is_visible()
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
