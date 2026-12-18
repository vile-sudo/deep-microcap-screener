"""
/static/app.js and /static/style.css, each put together from a folder of smaller files.

    /static/app.js       frontend/static/app/*.js       (described below)
    /static/style.css    frontend/static/style/*.css    (joined end to end, nothing added)

The stylesheet is the simple case: later rules override earlier ones, so its files are joined in
file-name order and that order is the cascade. The script needs two extra lines:

The India site's script is one long function, boot(): it loads the board's data, then everything else
(every page, every handler) is declared inside it so it can all see that data. That is fine for the
browser and miserable to edit as a single 8,000-line file, so the source is kept as one file per page
and joined here, in file-name order:

    00-prelude.js      runs before boot(): "use strict" and fetchJSON
    10-... 90-...      the body of boot(), in order
    99-run.js          runs after it: the call to boot() and what to show if it fails

The join adds exactly two lines, `async function boot() {` and its closing `}`. Nothing is rewritten,
reordered or minified, so the browser gets the same script it would if this were still one file --
a line number in a browser error is a line of the joined script, and `where` below turns it back
into a file and line:

    cd backend
    python -m app.app_bundle where 6431       which source file is line 6431 of /static/app.js
    python -m app.app_bundle where 2790 css   ... and of /static/style.css
    python -m app.app_bundle write app.js     save the joined script, to read or diff it

There is no build step and nothing generated is kept in git: the join happens on the first request
after any part changes.
"""
from __future__ import annotations

import sys
import threading
from email.utils import formatdate
from hashlib import md5
from pathlib import Path

from fastapi import Request
from fastapi.responses import Response

PARTS_DIR = Path(__file__).resolve().parent.parent.parent / "frontend" / "static" / "app"
STYLE_DIR = PARTS_DIR.parent / "style"
PRELUDE, RUN = "00-prelude.js", "99-run.js"
OPEN, CLOSE = b"async function boot() {", b"}"

_lock = threading.Lock()
_caches: dict = {}          # "js" / "css" -> {"stamp", "body", "etag", "modified"}


def parts(directory: Path | None = None) -> list[Path]:
    """The source files, in the order they are joined."""
    return sorted((directory or PARTS_DIR).glob("*.js"), key=lambda p: p.name)


def join(files: list[Path]) -> tuple[bytes, list[tuple[str, int, int]]]:
    """The joined script, and where each file landed in it: (file name, first line, last line), 1-based."""
    names = [p.name for p in files]
    if not files or names[0] != PRELUDE or names[-1] != RUN:
        raise FileNotFoundError(f"frontend/static/app/ must hold {PRELUDE} ... {RUN}; found {names[:1]} ... {names[-1:]}")
    chunks = [p.read_bytes() for p in files]
    nl = b"\r\n" if b"\r\n" in chunks[0] else b"\n"
    out: list[bytes] = []
    index: list[tuple[str, int, int]] = []
    line = 1
    for i, (p, chunk) in enumerate(zip(files, chunks)):
        if chunk and not chunk.endswith(b"\n"):
            chunk += nl                                   # a file saved without a final newline must not swallow the next one
        if i == 1:
            out.append(OPEN + nl)
            line += 1
        if i == len(files) - 1:
            out.append(CLOSE + nl)
            line += 1
        n = chunk.count(b"\n")
        index.append((p.name, line, line + n - 1))
        line += n
        out.append(chunk)
    return b"".join(out), index


def style_parts(directory: Path | None = None) -> list[Path]:
    """The stylesheet's source files, in the order they are joined (which is the order of the cascade)."""
    return sorted((directory or STYLE_DIR).glob("*.css"), key=lambda p: p.name)


def join_style(files: list[Path]) -> tuple[bytes, list[tuple[str, int, int]]]:
    """The joined stylesheet, and where each file landed in it. Nothing is added between the files."""
    if not files:
        raise FileNotFoundError("frontend/static/style/ holds no .css files")
    chunks = [p.read_bytes() for p in files]
    nl = b"\r\n" if b"\r\n" in chunks[0] else b"\n"
    out, index, line = [], [], 1
    for p, chunk in zip(files, chunks):
        if chunk and not chunk.endswith(b"\n"):
            chunk += nl
        n = chunk.count(b"\n")
        index.append((p.name, line, line + n - 1))
        line += n
        out.append(chunk)
    return b"".join(out), index


KINDS = {"js": (parts, join, "text/javascript; charset=utf-8"),
         "css": (style_parts, join_style, "text/css; charset=utf-8")}


def _current(kind: str) -> dict:
    list_files, joiner, _ = KINDS[kind]
    files = list_files()
    stamp = tuple((p.name, p.stat().st_mtime_ns, p.stat().st_size) for p in files)
    with _lock:
        hit = _caches.get(kind)
        if hit and hit["stamp"] == stamp:
            return hit
    body, _ = joiner(files)
    fresh = {"stamp": stamp, "body": body, "etag": '"' + md5(body).hexdigest() + '"',
             "modified": formatdate(max((s[1] for s in stamp), default=0) / 1e9, usegmt=True)}
    with _lock:
        _caches[kind] = fresh
    return fresh


def _respond(request: Request, kind: str) -> Response:
    cur = _current(kind)
    headers = {"ETag": cur["etag"], "Last-Modified": cur["modified"]}
    if request.headers.get("if-none-match") == cur["etag"]:
        return Response(status_code=304, headers=headers)
    return Response(cur["body"], media_type=KINDS[kind][2], headers=headers)


def response(request: Request) -> Response:
    """What /static/app.js answers: the joined script, or 304 when the browser already has this exact one."""
    return _respond(request, "js")


def style_response(request: Request) -> Response:
    """What /static/style.css answers, the same way."""
    return _respond(request, "css")


def where(line: int, kind: str = "js") -> str:
    list_files, joiner, _ = KINDS[kind]
    folder = "app" if kind == "js" else "style"
    _, index = joiner(list_files())
    for name, first, last in index:
        if first <= line <= last:
            return f"frontend/static/{folder}/{name}:{line - first + 1}"
    return "that line is one of the two the join adds (the opening or closing of boot), or past the end"


if __name__ == "__main__":
    if len(sys.argv) in (3, 4) and sys.argv[1] == "where" and sys.argv[2].isdigit() and sys.argv[3:] in ([], ["css"], ["js"]):
        print(where(int(sys.argv[2]), (sys.argv[3:] or ["js"])[0]))
    elif len(sys.argv) == 3 and sys.argv[1] == "write":
        Path(sys.argv[2]).write_bytes(join(parts())[0])
        print(f"wrote {sys.argv[2]}")
    else:
        print(__doc__)
