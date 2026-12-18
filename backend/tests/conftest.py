"""
Shared setup for the test suite.

    pip install -r backend/requirements-dev.txt
    python -m pytest backend/tests

The tests run the real app against the data files in this repo, with:
  - a throwaway SQLite database (never backend/data/screener.db),
  - no admin configured, so the account gate is open,
  - no API keys and no background jobs,
  - the network blocked, so a test can never depend on NSE, Zerodha or a news
    site being up, and nothing is fetched or pushed anywhere.
"""
import os
import socket
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
REPO = BACKEND.parent
FRONTEND = REPO / "frontend"
DATA = BACKEND / "data"

# Must be set before anything imports app.config (settings are read once).
_TMP = tempfile.mkdtemp(prefix="deepsweep-tests-")
TEST_ENV = {
    "DATABASE_URL": "sqlite:///" + (Path(_TMP) / "test.db").as_posix(),
    "BACKGROUND_JOBS": "false",
    "ADMIN_EMAIL": "", "ADMIN_PASSWORD": "", "AUTH_USERNAME": "", "AUTH_PASSWORD": "",
    "KITE_API_KEY": "", "KITE_API_SECRET": "", "KITE_ADMIN_KEY": "",
    "NEWSDATA_API_KEY": "", "GH_DISPATCH_TOKEN": "", "CRON_KEY": "",
    "FIREBASE_CREDENTIALS_JSON": "", "VAPID_PUBLIC_KEY": "", "VAPID_PRIVATE_KEY": "",
    # The site started for the browser tests can reach the network; without this it would stop to
    # download the 250 MB disclosures archive the first time a company page asks for history.
    "DISCLOSURES_RELEASE": "no-such-release-for-tests",
}
os.environ.update(TEST_ENV)
sys.path.insert(0, str(BACKEND))

LOCAL = ("127.0.0.1", "localhost", "::1")
_connect, _getaddrinfo = socket.socket.connect, socket.getaddrinfo


def _guarded_connect(self, address):
    if isinstance(address, tuple) and address[0] not in LOCAL:
        raise OSError(f"network is blocked in tests (tried {address[0]})")
    return _connect(self, address)


def _guarded_getaddrinfo(host, *args, **kwargs):
    if host not in LOCAL and host is not None:
        raise socket.gaierror(f"network is blocked in tests (tried {host})")
    return _getaddrinfo(host, *args, **kwargs)


@pytest.fixture(scope="session", autouse=True)
def no_network():
    socket.socket.connect, socket.getaddrinfo = _guarded_connect, _guarded_getaddrinfo
    yield
    socket.socket.connect, socket.getaddrinfo = _connect, _getaddrinfo


@pytest.fixture(scope="session")
def app(no_network):
    from app.database import Base, engine
    from app.main import app as fastapi_app
    from app.seed import seed_if_changed

    Base.metadata.create_all(bind=engine)
    seed_if_changed()
    return fastapi_app


@pytest.fixture(scope="session")
def client(app):
    from fastapi.testclient import TestClient

    # No `with`: the lifespan (and so every background job) never starts.
    return TestClient(app, raise_server_exceptions=False)
