"""
/static/app.js is joined on request from the per-page files in frontend/static/app/ (app/app_bundle.py).
The browser tests in test_frontend.py prove the joined script runs; these cover the join itself.
"""
import pytest

from conftest import FRONTEND


def test_the_source_is_the_parts_not_a_stray_copy():
    from app import app_bundle as AB
    names = [p.name for p in AB.parts()]
    assert names[0] == AB.PRELUDE and names[-1] == AB.RUN and len(names) > 5
    assert not (FRONTEND / "static" / "app.js").exists(), \
        "frontend/static/app.js is joined on request -- edit the files in frontend/static/app/ and delete this copy"


def test_join_wraps_the_middle_files_in_boot(tmp_path):
    from app import app_bundle as AB
    (tmp_path / "00-prelude.js").write_bytes(b'"use strict";\nfunction a(){}\n')
    (tmp_path / "10-one.js").write_bytes(b"  const x = 1;\n")
    (tmp_path / "20-two.js").write_bytes(b"  const y = 2;")            # no final newline
    (tmp_path / "99-run.js").write_bytes(b"boot();\n")
    body, index = AB.join(AB.parts(tmp_path))
    assert body == b'"use strict";\nfunction a(){}\nasync function boot() {\n  const x = 1;\n  const y = 2;\n}\nboot();\n'
    assert index == [("00-prelude.js", 1, 2), ("10-one.js", 4, 4), ("20-two.js", 5, 5), ("99-run.js", 7, 7)]


def test_join_keeps_windows_line_endings(tmp_path):
    from app import app_bundle as AB
    (tmp_path / "00-prelude.js").write_bytes(b'"use strict";\r\n')
    (tmp_path / "10-one.js").write_bytes(b"  const x = 1;\r\n")
    (tmp_path / "99-run.js").write_bytes(b"boot();\r\n")
    body, _ = AB.join(AB.parts(tmp_path))
    assert body == b'"use strict";\r\nasync function boot() {\r\n  const x = 1;\r\n}\r\nboot();\r\n'


def test_join_refuses_a_folder_without_its_two_ends(tmp_path):
    from app import app_bundle as AB
    (tmp_path / "10-one.js").write_bytes(b"const x = 1;\n")
    with pytest.raises(FileNotFoundError):
        AB.join(AB.parts(tmp_path))


def test_a_line_of_the_joined_script_maps_back_to_its_file():
    from app import app_bundle as AB
    body, index = AB.join(AB.parts())
    lines = body.split(b"\n")
    assert AB.where(1) == f"frontend/static/app/{AB.PRELUDE}:1"
    for name, first, last in index:
        source = (AB.PARTS_DIR / name).read_bytes().split(b"\n")
        assert lines[first - 1] == source[0], name
        assert AB.where(last) == f"frontend/static/app/{name}:{last - first + 1}"
    opening = next(i for i, text in enumerate(lines, 1) if text.rstrip(b"\r") == AB.OPEN)
    assert "the join adds" in AB.where(opening)


def test_the_route_serves_the_joined_script(client):
    r = client.get("/static/app.js?v=1")
    assert r.status_code == 200 and "javascript" in r.headers["content-type"]
    assert r.text.lstrip().startswith('"use strict"') and "async function boot() {" in r.text
    assert r.text.rstrip().endswith("});")
    again = client.get("/static/app.js", headers={"If-None-Match": r.headers["etag"]})
    assert again.status_code == 304 and not again.content
    assert client.get("/static/style.css").status_code == 200          # every other static file is untouched
