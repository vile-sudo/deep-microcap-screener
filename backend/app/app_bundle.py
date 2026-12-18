"""
/static/app.js, put together from the files in frontend/static/app/.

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
PRELUDE, RUN = "00-prelude.js", "99-run.js"
OPEN, CLOSE = b"async function boot() {", b"}"

_lock = threading.Lock()
_cache: dict = {"stamp": None, "body": b"", "etag": "", "modified": ""}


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


def _current() -> dict:
    files = parts()
    stamp = tuple((p.name, p.stat().st_mtime_ns, p.stat().st_size) for p in files)
    with _lock:
        if _cache["stamp"] == stamp:
            return _cache
    body, _ = join(files)
    fresh = {"stamp": stamp, "body": body, "etag": '"' + md5(body).hexdigest() + '"',
             "modified": formatdate(max((s[1] for s in stamp), default=0) / 1e9, usegmt=True)}
    with _lock:
        _cache.update(fresh)
        return _cache


def response(request: Request) -> Response:
    """What /static/app.js answers: the joined script, or 304 when the browser already has this exact one."""
    cur = _current()
    headers = {"ETag": cur["etag"], "Last-Modified": cur["modified"]}
    if request.headers.get("if-none-match") == cur["etag"]:
        return Response(status_code=304, headers=headers)
    return Response(cur["body"], media_type="text/javascript; charset=utf-8", headers=headers)


def where(line: int) -> str:
    _, index = join(parts())
    for name, first, last in index:
        if first <= line <= last:
            return f"frontend/static/app/{name}:{line - first + 1}"
    return "that line is one of the two the join adds (the opening or closing of boot), or past the end"


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "where" and sys.argv[2].isdigit():
        print(where(int(sys.argv[2])))
    elif len(sys.argv) == 3 and sys.argv[1] == "write":
        Path(sys.argv[2]).write_bytes(join(parts())[0])
        print(f"wrote {sys.argv[2]}")
    else:
        print(__doc__)
