"""The daily auto-screen's own rules (backend/scripts/auto_screen.py): what counts as
backward-integration evidence, and who the small & mid cap tier takes."""
import sys

from conftest import BACKEND

sys.path.insert(0, str(BACKEND / "scripts"))
import auto_screen as A  # noqa: E402


def test_backward_integration_evidence():
    rx = A.EVIDENCE["backward_integration"]
    for text in ("We are a backward integrated manufacturer of transmission line towers.",
                 "The Company completed backward integration into fasteners.",
                 "Our vertically integrated operations give us cost control.",
                 "We operate a fully integrated manufacturing facility at Tarapur."):
        assert rx.search(text), text
    for text in ("We have integrated our ERP systems.", "The integrated annual report is attached.",
                 "An integrated approach to risk management."):
        assert not rx.search(text), text
    found = A.find_evidence("We are a backward integrated manufacturer of solar structures.", "Acme Ltd", "Prospectus", True)
    assert "backward_integration" in found
    # an industry remark that is not about the company is not evidence
    assert not A.find_evidence("Steel makers in India are backward integrated.", "Acme Ltd", "Annual Report", True)
    assert "backward_integration" in A.LABEL


def test_a_listing_that_could_not_be_judged_is_checked_again_in_a_week():
    today = "2026-12-30"
    no_sector = {"on": "2026-12-11", "result": "sector", "detail": "no sector"}
    assert A.unjudged(no_sector, "11-DEC-2026", today)                       # Tieramet, checked on its listing day
    assert not A.unjudged({**no_sector, "on": "2026-12-27"}, "11-DEC-2026", today)   # checked three days ago
    assert not A.unjudged(no_sector, "04-MAR-2019", today)                   # an old listing screener never classified
    assert not A.unjudged(no_sector, None, today)
    assert A.unjudged({"on": "2026-12-11", "result": "not on screener"}, "09-DEC-2026", today)
    assert A.unjudged({"on": "2026-12-11", "result": "error", "detail": "timeout"}, None, today)
    # a real verdict still waits the full quarter
    assert not A.unjudged({"on": "2026-12-11", "result": "sector", "detail": "Finance / NBFC"}, "11-DEC-2026", today)
    assert not A.unjudged({"on": "2026-12-11", "result": "gates"}, "11-DEC-2026", today)


def test_concall_is_read_when_there_is_no_annual_report_or_prospectus(monkeypatch):
    from bs4 import BeautifulSoup
    page = BeautifulSoup("""<section id="documents"><div class="documents annual-reports"><h3>Annual reports</h3></div>
        <div class="documents concalls"><h3>Concalls</h3><ul><li><div>Dec 2026</div>
        <a class="concall-link" href="https://example.org/t.pdf">Transcript</a><a class="concall-link" href="https://example.org/p.pdf">PPT</a>
        </li></ul></div></section>""", "html.parser")
    assert A.concall_link(page) == ("https://example.org/t.pdf", "Concall transcript")
    assert A.concall_link(BeautifulSoup("<section id='documents'></section>", "html.parser")) is None
    read = []
    monkeypatch.setattr(A, "annual_report_text", lambda url, pages=0: read.append(url) or
                        "We are the largest manufacturer of copper foils in India and we are backward integrated.")
    ev, *_ = A.moat_evidence({"name": "Acme Ltd", "about": "", "key_points": ""}, page, None)
    assert read == ["https://example.org/t.pdf"] and ev
    assert all(v["source"] == "Concall transcript" and v["url"] == "https://example.org/t.pdf" for v in ev.values())
    monkeypatch.setattr(A, "annual_report_text", lambda url, pages=0: "We expect revenue growth of 30% in the coming year.")
    assert A.moat_evidence({"name": "Acme Ltd", "about": "", "key_points": ""}, page, None)[1] is None   # no guidance read from a call


def test_small_and_mid_cap_tier_limits():
    hidden = {"num_shareholders": 12000, "market_cap_cr": 900}
    wider = {"num_shareholders": 55232, "market_cap_cr": 11684}          # widely held, still inside the tier
    assert A.known_to_public(hidden, 1) is None
    assert A.known_to_public(wider, 1) and A.smid_blocked(wider) is None
    assert "shareholders" in A.smid_blocked({"num_shareholders": 675400, "market_cap_cr": 9000})
    assert "market cap" in A.smid_blocked({"num_shareholders": 60000, "market_cap_cr": 123494})
    assert A.HOLDERS_MAX_T2 < A.SMID_HOLDERS_MAX and A.CAP_MAX_T2 < A.SMID_CAP_MAX
