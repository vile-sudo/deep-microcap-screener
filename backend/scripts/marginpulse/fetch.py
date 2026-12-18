"""Polite downloaders for NSE.

Two hosts behave differently:
- nsearchives.nseindia.com (daily files) accepts an ordinary session with browser headers.
- www.nseindia.com (the pledge feed) rejects ordinary scripts, so for that we use
  curl_cffi, which presents itself exactly like Chrome, and load the home page first
  for cookies.
Neither needs a login or member code.
"""
import logging
import time
from datetime import date

import requests

from . import config

log = logging.getLogger("mtf")

HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"),
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.nseindia.com/all-reports",
}


class FetchError(Exception):
    pass


def _looks_like_zip(content: bytes) -> bool:
    return content[:2] == b"PK"


def _looks_like_csv(content: bytes) -> bool:
    head = content[:300].lstrip().lower()
    return bool(head) and not head.startswith(b"<") and b"," in head


class NSEClient:
    """Archive downloads: browser-like session with throttling, retries and backoff."""

    def __init__(self, pause: float = config.REQUEST_PAUSE_SECONDS,
                 retries: int = config.REQUEST_RETRIES):
        self.session = requests.Session()
        self.session.headers.update(HEADERS)
        self.pause = pause
        self.retries = retries
        self._last = 0.0

    def _throttle(self) -> None:
        wait = self.pause - (time.monotonic() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.monotonic()

    def _warm_up(self) -> None:
        try:
            self._throttle()
            self.session.get(config.NSE_HOME, timeout=20)
        except requests.RequestException:
            pass

    def get(self, url: str, valid=_looks_like_zip) -> bytes | None:
        """Return the file's bytes, or None if NSE says it does not exist (404)."""
        problem = ""
        for attempt in range(self.retries):
            if attempt:
                time.sleep(2 ** attempt)            # backoff: 2s, 4s, 8s
            self._throttle()
            try:
                resp = self.session.get(url, timeout=45)
            except requests.RequestException as exc:
                problem = f"network problem: {exc.__class__.__name__}"
                log.warning("Attempt %d failed for %s (%s)", attempt + 1, url, problem)
                continue
            if resp.status_code == 404:
                return None
            if resp.status_code == 200 and valid(resp.content):
                return resp.content
            if resp.status_code in (401, 403):
                self._warm_up()
            problem = (f"HTTP {resp.status_code}" if resp.status_code != 200
                       else "NSE returned something that is not the expected file")
            log.warning("Attempt %d failed for %s (%s)", attempt + 1, url, problem)
        raise FetchError(f"Could not download {url.rsplit('/', 1)[-1]} after "
                         f"{self.retries} attempts ({problem})")

    def mtf_zip(self, d: date) -> bytes | None:
        return self.get(config.MTF_URL.format(d=d))

    def bhavcopy_zip(self, d: date) -> bytes | None:
        return self.get(config.BHAV_URL.format(d=d))

    def collateral_csv(self, d: date) -> bytes | None:
        return self.get(config.COLLATERAL_URL.format(d=d), _looks_like_csv)

    def listing_csv(self) -> bytes | None:
        return self.get(config.LISTING_URL, _looks_like_csv)


def fetch_pledge_feed(retries: int = 3, pause: float = config.REQUEST_PAUSE_SECONDS):
    """Download NSE's pledged-data feed (all companies, one request). Returns parsed JSON."""
    try:
        from curl_cffi import requests as cr
    except Exception as exc:                    # library missing or blocked
        raise FetchError(f"curl_cffi is not available: {exc}") from exc
    problem = ""
    for attempt in range(retries):
        if attempt:
            time.sleep(5 * 2 ** attempt)        # backoff: 10s, 20s
        try:
            s = cr.Session(impersonate="chrome")
            r = s.get(config.NSE_HOME + "/", timeout=30)        # cookies
            if r.status_code != 200:
                problem = f"home page HTTP {r.status_code}"
                continue
            time.sleep(pause)
            s.get(config.PLEDGE_PAGE, timeout=30)
            time.sleep(pause)
            r = s.get(config.PLEDGE_API, timeout=60,
                      headers={"Referer": config.PLEDGE_PAGE,
                               "Accept": "application/json, text/plain, */*"})
            if r.status_code == 200 and "json" in (r.headers.get("content-type") or ""):
                return r.json()
            problem = f"feed HTTP {r.status_code}"
        except Exception as exc:
            problem = f"{exc.__class__.__name__}: {str(exc)[:120]}"
        log.warning("Pledge feed attempt %d failed (%s)", attempt + 1, problem)
    raise FetchError(f"Could not download NSE's pledge feed after {retries} attempts ({problem})")
