"""
A marker on every page of a copy of the site that is not the live one.

The staging copy on the server (deploy/windows-server.ps1, -StagingPort) looks exactly like the live
site, which is the point of it and also the danger: it is easy to forget which one a tab is showing.
When SITE_LABEL_FILE names a file, its one line of text ("STAGING - branch staging - 1a2b3c4") is
shown in a small fixed ribbon on every HTML page. The file is re-read on each page load, so the
ribbon follows the code the copy is running without a restart. The live site sets nothing and
serves its pages untouched.
"""
from __future__ import annotations

import html
from pathlib import Path

from fastapi.responses import FileResponse, HTMLResponse, Response

from .config import get_settings

RIBBON = ('<div style="position:fixed;left:10px;bottom:10px;z-index:2147483647;padding:6px 12px;border-radius:6px;'
          'background:#b45309;color:#fff;font:600 12px/1.3 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35);'
          'pointer-events:none" id="site-label">%s</div>')


def text() -> str:
    name = get_settings().site_label_file
    if not name:
        return ""
    try:
        return Path(name).read_text(encoding="utf-8-sig").strip()[:160]
    except OSError:
        return ""


def page(path: Path, headers: dict) -> Response:
    """The HTML file as is, or with the ribbon added just before </body> when this copy is labelled."""
    label = text()
    if not label:
        return FileResponse(path, headers=headers)
    body = path.read_text(encoding="utf-8")
    ribbon = RIBBON % html.escape(label)
    body = body.replace("</body>", ribbon + "</body>", 1) if "</body>" in body else body + ribbon
    return HTMLResponse(body, headers=headers)
