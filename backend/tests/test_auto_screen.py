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


def test_small_and_mid_cap_tier_limits():
    hidden = {"num_shareholders": 12000, "market_cap_cr": 900}
    wider = {"num_shareholders": 55232, "market_cap_cr": 11684}          # widely held, still inside the tier
    assert A.known_to_public(hidden, 1) is None
    assert A.known_to_public(wider, 1) and A.smid_blocked(wider) is None
    assert "shareholders" in A.smid_blocked({"num_shareholders": 675400, "market_cap_cr": 9000})
    assert "market cap" in A.smid_blocked({"num_shareholders": 60000, "market_cap_cr": 123494})
    assert A.HOLDERS_MAX_T2 < A.SMID_HOLDERS_MAX and A.CAP_MAX_T2 < A.SMID_CAP_MAX
