"""
The marker a staging copy of the site puts on every page (app/site_label.py). The live site sets no
label file, so its pages must go out exactly as they are on disk.
"""
from types import SimpleNamespace

from conftest import FRONTEND


def test_the_live_site_serves_its_pages_untouched(client):
    for url, name in (("/", "index.html"), ("/us", "us.html"), ("/login", "login.html"), ("/privacy", "privacy.html")):
        r = client.get(url)
        assert r.status_code == 200 and r.content == (FRONTEND / name).read_bytes(), url
        assert r.headers["cache-control"] == "no-cache"


def test_a_labelled_copy_says_so_on_every_page(client, tmp_path, monkeypatch):
    from app import site_label
    label = tmp_path / "label.txt"
    label.write_text("﻿STAGING - staging branch 1a2b3c4 <b> - not the live site\n", encoding="utf-8")
    monkeypatch.setattr(site_label, "get_settings", lambda: SimpleNamespace(site_label_file=str(label)))
    for url in ("/", "/us", "/login", "/privacy"):
        r = client.get(url)
        assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"
        assert 'id="site-label">STAGING - staging branch 1a2b3c4 &lt;b&gt; - not the live site</div></body>' in r.text, url
    label.write_text("STAGING - staging branch 9f8e7d6 - not the live site", encoding="utf-8")
    assert "9f8e7d6" in client.get("/").text                      # re-read on every page load, no restart


def test_a_missing_label_file_is_no_label(client, tmp_path, monkeypatch):
    from app import site_label
    monkeypatch.setattr(site_label, "get_settings", lambda: SimpleNamespace(site_label_file=str(tmp_path / "gone.txt")))
    assert "site-label" not in client.get("/").text
