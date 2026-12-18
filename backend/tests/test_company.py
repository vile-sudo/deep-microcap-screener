"""
The company page's own data: three years of disclosures (app/disclosures_archive.company) and the
headlines about one company (app/company_news.py). Small made-up files; the real archive is never touched.
"""
import json

import pytest

from test_disclosures import DEALS, FILINGS, archive  # noqa: F401  (the small archive fixture)


# ---------------------------------------------------------------- name matching
@pytest.mark.parametrize("name, phrase", [
    ("Premier Explosives Ltd.", "premier explosives"),
    ("Solar Industries India Ltd", "solar industries india"),     # never cut down to "solar"
    ("Insecticides (India) Limited", "insecticides india"),
    ("Wanbury Ltd", "wanbury"),                                   # one word, but long enough to be a name
    ("Mazda Ltd", None),                                          # one short word: too easy to hit by accident
    ("", None),
])
def test_what_a_headline_must_contain(name, phrase):
    from app import company_news as N
    assert N.name_phrase(name) == phrase


def test_only_headlines_that_name_the_company_match():
    from app import company_news as N
    by_phrase = {"premier explosives": ["PREMEXPLN"], "solar industries india": ["SOLARINDS"], "wanbury": ["WANBURY"]}
    import re
    regex = re.compile(r"(?<![a-z0-9])(?:" + "|".join(sorted(by_phrase, key=len, reverse=True)) + r")(?![a-z0-9])")
    items = [
        {"title": "Premier Explosives bags Rs 311 crore defence export order", "link": "https://example.com/a",
         "source": "Example", "published": "2026-12-10 20:00:00"},
        {"title": "Nio opens first solar-powered battery swap station", "link": "https://example.com/b",
         "source": "Example", "published": "2026-12-10 04:00:00"},
        {"title": "Wanbury's USFDA clearance; Premier Explosives order", "link": "https://example.com/c",
         "source": "Example", "published": "2026-12-11 04:00:00"},
        {"title": "Wanburys is a different word", "link": "", "source": "", "published": "2026-12-11 04:00:00"},
    ]
    hits = N.match_items(items, by_phrase, regex)
    assert sorted(hits) == ["PREMEXPLN", "WANBURY"]
    assert len(hits["PREMEXPLN"]) == 2 and len(hits["WANBURY"]) == 1
    assert hits["PREMEXPLN"][0]["date"] == "2026-12-11"           # 20:00 UTC is already the next day in India


def test_headlines_found_when_the_stock_moved(tmp_path, monkeypatch):
    from app import company_news as N
    day = {"trade_date": "2026-12-16", "moves": [
        {"symbol": "AAA", "pct_change": 12.5, "why": {"evidence": [
            {"tier": "news", "kind": "order win", "detail": "AAA wins a large order", "url": "https://example.com/1", "source": "Wire"},
            {"tier": "news", "kind": "order win", "detail": "AAA wins a large order", "url": "https://example.com/2", "source": "Other"},
            {"tier": "deal", "kind": "bulk deal", "detail": "SOMEONE buy 1,000 shares", "url": "", "source": ""}]}},
        {"symbol": "BBB", "pct_change": -5.0, "why": None}]}
    (tmp_path / "2026-12-16.json").write_text(json.dumps(day), encoding="utf-8")
    (tmp_path / "latest.json").write_text(json.dumps(day), encoding="utf-8")      # not a day file: ignored
    monkeypatch.setattr(N, "MOVERS_DIR", tmp_path)
    monkeypatch.setattr(N.nc, "ARCHIVE_DIR", tmp_path / "none")
    news = N.for_company(None, "aaa")
    assert [(n["title"], n["date"], n["move"]) for n in news] == [("AAA wins a large order", "2026-12-16", 12.5)]
    assert N.for_company(None, "BBB") == []


# ---------------------------------------------------------------- three years of disclosures
def test_everything_on_file_for_one_symbol(archive):  # noqa: F811
    got = archive.company("AAA")
    assert len(got["deals"]) == len([d for d in DEALS if d["symbol"] == "AAA"])
    assert len(got["ann"]) == len([f for f in FILINGS if f["symbol"] == "AAA"])
    assert got["ins"] == []
    assert got["since"] == min(d["date"] for d in DEALS)
    assert [d["date"] for d in got["deals"]] == sorted((d["date"] for d in got["deals"]), reverse=True)
    assert sum(d["rt"] for d in got["deals"]) == 4                # both legs of the two same-day round trips
    assert archive.company("NOSUCH")["deals"] == []


def test_the_page_gets_history_and_news(archive, client):  # noqa: F811
    j = client.get("/api/company-activity-in/aaa").json()
    assert j["symbol"] == "AAA" and j["since"] == min(d["date"] for d in DEALS)
    assert len(j["deals"]) == 6 and len(j["announcements"]) == 2 and j["insider"] == []
    assert isinstance(j["news"], list)


def test_without_an_archive_the_page_falls_back_to_the_feeds(client, monkeypatch):
    from app import disclosures_archive as A
    monkeypatch.setattr(A, "archive_path", lambda: None)
    j = client.get("/api/company-activity-in/HINDCOPPER").json()
    assert j["since"] is None
    assert {"announcements", "deals", "insider", "news"} <= set(j)
