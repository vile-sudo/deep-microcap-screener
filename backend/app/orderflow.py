"""Order book and order flow for watchlist companies, recorded live from Zerodha.

What is kept
------------
While the market is open and Zerodha is connected (the daily login in app/kite.py), one background thread
holds Kite's live feed open for every India company on anybody's watchlist and writes, per company per day,
data/orderflow/<date>/<code>.json:

  bars     one per 5 minutes: open/high/low/close, and at every traded price how much was SOLD into the bid
           and how much was BOUGHT from the ask (the "footprint"), with the bar's totals
  depth    the five best bids and asks, and the total buy/sell quantity waiting, once every 5 minutes and
           once more at the close
  last     the latest quote seen
  summary  the day in one row (bought, sold, delta, volume recorded against the exchange's volume)

How a trade gets a side
-----------------------
The feed is not every trade: it is a snapshot a few times a second, each carrying the last price, the day's
volume so far and the order book. The volume added since the previous snapshot is taken as traded at the new
last price, and is a BUY when that price is at or above the best ask of the previous snapshot, a SELL when at
or below its best bid, and otherwise follows the direction of the last price change. For thinly traded
companies that is nearly trade by trade; for busy ones several trades merge into one reading, so the split is
an estimate. Nothing here can be filled in afterwards -- a day not recorded is a day not kept.

The data is the account owner's own Zerodha feed, so routers/orderflow.py shows it to the admin only.
The files live on the server's data volume, never in git.
"""
from __future__ import annotations

import json
import logging
import os
import struct
import threading
import time
from datetime import datetime
from pathlib import Path

from . import charts, kite
from .config import get_settings

log = logging.getLogger("deepsweep")

DIR = Path(os.environ.get("ORDERFLOW_DIR") or charts.BACKEND_DIR / "data" / "orderflow")
WS = "wss://ws.kite.trade"
SLOT_MINUTES = 5
OPEN, CLOSE = "09:15", "15:30"
MAX_CODES = 150          # companies recorded at once (Kite allows far more; this bounds the disk used)
FLUSH_SECONDS = 30
RESYNC_SECONDS = 300     # how often the watchlists are re-read for new stars
LOCK = DIR / ".recorder"

_state: dict = {"thread": None, "codes": [], "since": None, "ticks": 0, "error": None}


# ------------------------------------------------------------- the feed
def parse(message: bytes) -> list[dict]:
    """Kite's binary frame -> full-mode ticks. A frame is a packet count, then length-prefixed packets; only
    the 184-byte full packet (quote + five-level depth) is read -- anything shorter is another mode."""
    if not isinstance(message, (bytes, bytearray)) or len(message) < 4:
        return []            # a 1-byte heartbeat, or text
    out, pos = [], 2
    for _ in range(struct.unpack(">H", message[:2])[0]):
        if pos + 2 > len(message):
            break
        size = struct.unpack(">H", message[pos:pos + 2])[0]
        packet = message[pos + 2:pos + 2 + size]
        pos += 2 + size
        if len(packet) < 184:
            continue
        (token, ltp, ltq, atp, vol, tbq, tsq, o, h, l, c, ltt, _oi, _oih, _oil, ts) = struct.unpack(">16I", packet[:64])
        div = 100.0          # equities quote in paise
        levels = [struct.unpack(">IIH", packet[64 + i * 12:74 + i * 12]) for i in range(10)]
        side = lambda rows: [[round(p / div, 2), q, n] for q, p, n in rows]   # noqa: E731
        out.append({"token": token, "ltp": round(ltp / div, 2), "ltq": ltq, "atp": round(atp / div, 2), "vol": vol,
                    "tbq": tbq, "tsq": tsq, "open": round(o / div, 2), "high": round(h / div, 2),
                    "low": round(l / div, 2), "close": round(c / div, 2), "ltt": ltt, "ts": ts,
                    "bids": side(levels[:5]), "asks": side(levels[5:])})
    return out


def _slot(now: datetime) -> str:
    m = (now.minute // SLOT_MINUTES) * SLOT_MINUTES
    return f"{now.hour:02d}:{m:02d}"


class Book:
    """One company's day, built tick by tick."""

    def __init__(self, code: str, symbol: str, exchange: str, date: str, saved: dict | None = None):
        saved = saved if saved and saved.get("date") == date else {}
        self.code, self.symbol, self.exchange, self.date = code, symbol, exchange, date
        self.bars: dict = saved.get("bars") or {}
        self.depth: list = saved.get("depth") or []
        self.last: dict | None = saved.get("last")
        self.dirty = False
        self._vol = self._bid = self._ask = self._ltp = None
        self._side = 1

    def _classify(self, ltp: float) -> int:
        """1 = bought from the ask, 0 = sold into the bid (see the module docstring)."""
        if self._ask and ltp >= self._ask:
            side = 1
        elif self._bid and ltp <= self._bid:
            side = 0
        elif self._ltp and ltp != self._ltp:
            side = 1 if ltp > self._ltp else 0
        else:
            side = self._side
        self._side = side
        return side

    def apply(self, t: dict, now: datetime) -> None:
        ltp, vol = t["ltp"], t["vol"]
        slot = _slot(now)
        if self._vol is not None and vol > self._vol and ltp and OPEN <= slot:
            added, side = vol - self._vol, self._classify(ltp)
            key = slot if slot < CLOSE else "15:25"   # the closing session prints into the day's last bar
            bar = self.bars.get(key)
            if bar is None:
                bar = self.bars[key] = {"o": ltp, "h": ltp, "l": ltp, "c": ltp, "v": 0, "buy": 0, "sell": 0, "lv": {}}
            bar["h"], bar["l"], bar["c"] = max(bar["h"], ltp), min(bar["l"], ltp), ltp
            bar["v"] += added
            bar["buy" if side else "sell"] += added
            level = bar["lv"].setdefault(f"{ltp:.2f}", [0, 0])
            level[side] += added
        self._vol, self._ltp = vol, ltp or self._ltp
        self._bid = t["bids"][0][0] if t["bids"] and t["bids"][0][1] else None
        self._ask = t["asks"][0][0] if t["asks"] and t["asks"][0][1] else None
        self.last = {"t": now.strftime("%H:%M:%S"), "ltp": ltp, "ltq": t["ltq"], "atp": t["atp"], "vol": vol,
                     "tbq": t["tbq"], "tsq": t["tsq"], "open": t["open"], "high": t["high"], "low": t["low"],
                     "prev_close": t["close"], "bids": t["bids"], "asks": t["asks"]}
        if OPEN <= slot:
            snap_slot = slot if slot < CLOSE else CLOSE
            snap = {"t": snap_slot, "ltp": ltp, "tbq": t["tbq"], "tsq": t["tsq"], "bids": t["bids"], "asks": t["asks"]}
            if not self.depth or self.depth[-1]["t"] < snap_slot:
                self.depth.append(snap)
            elif snap_slot == CLOSE:               # keep the book as it stood at the very end
                self.depth[-1] = snap
        self.dirty = True

    def summary(self) -> dict:
        buy = sum(b["buy"] for b in self.bars.values())
        sell = sum(b["sell"] for b in self.bars.values())
        close = self.depth[-1] if self.depth else {}
        return {"date": self.date, "buy": buy, "sell": sell, "delta": buy - sell, "recorded": buy + sell,
                "volume": (self.last or {}).get("vol"), "close": (self.last or {}).get("ltp"),
                "prev_close": (self.last or {}).get("prev_close"), "bars": len(self.bars),
                "tbq": close.get("tbq"), "tsq": close.get("tsq")}

    def to_json(self) -> dict:
        return {"code": self.code, "symbol": self.symbol, "exchange": self.exchange, "date": self.date,
                "slot_minutes": SLOT_MINUTES, "summary": self.summary(), "bars": self.bars, "depth": self.depth,
                "last": self.last}


# ---------------------------------------------------------------- files
def _path(date: str, code: str) -> Path:
    return DIR / date / f"{charts.safe_name(code)}.json"


def _read(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def save(book: Book) -> None:
    path = _path(book.date, book.code)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(book.to_json(), separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
    book.dirty = False


def load(code: str, date: str) -> dict | None:
    return _read(_path(date, code))


def days(code: str | None = None) -> list[str]:
    """Days on file, oldest first -- for one company when a code is given."""
    if not DIR.exists():
        return []
    name = f"{charts.safe_name(code)}.json" if code else None
    return sorted(p.name for p in DIR.iterdir()
                  if p.is_dir() and len(p.name) == 10 and (name is None or (p / name).exists()))


def history(code: str, limit: int = 60) -> list[dict]:
    """The day-by-day record of one company, latest first."""
    out = []
    for d in reversed(days(code)[-limit:]):
        day = load(code, d)
        if day and day.get("summary"):
            out.append(day["summary"])
    return out


# ------------------------------------------------------------- recorder
def watched_codes() -> list[str]:
    """Every India company starred by anybody, most-starred first."""
    from sqlalchemy import func
    from .database import SessionLocal
    from .models import WatchItem
    with SessionLocal() as db:
        rows = (db.query(WatchItem.code, func.count(WatchItem.id))
                .filter(func.upper(WatchItem.market) == "IN").group_by(WatchItem.code).all())
    return [c for c, _ in sorted(rows, key=lambda r: (-r[1], r[0]))][:MAX_CODES]


def targets() -> dict[int, tuple[str, str, str]]:
    """Kite instrument token -> (board code, exchange, exchange symbol) for the companies to record."""
    idx = charts.load_index().get("companies", {})
    tokens = kite.instrument_tokens()
    out = {}
    for code in watched_codes():
        st = idx.get(code)
        tok = tokens.get((st["exchange"], st["symbol"])) if st else None
        if tok:
            out[tok] = (code, st["exchange"], st["symbol"])
    return out


def should_run(now: datetime | None = None) -> bool:
    now = (now or datetime.now(kite.IST)).astimezone(kite.IST)
    mins = now.hour * 60 + now.minute
    return (now.weekday() < 5 and 9 * 60 <= mins <= 15 * 60 + 35
            and kite.configured() and bool(kite.session()))


def _take_lock() -> bool:
    DIR.mkdir(parents=True, exist_ok=True)
    try:
        if time.time() - LOCK.stat().st_mtime > 3 * FLUSH_SECONDS:
            LOCK.unlink()            # a recorder that died without letting go
    except OSError:
        pass
    try:
        os.close(os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
        return True
    except FileExistsError:
        return False


def _send(ws, tokens: list[int], action: str = "subscribe") -> None:
    if not tokens:
        return
    ws.send(json.dumps({"a": action, "v": tokens}))
    if action == "subscribe":
        ws.send(json.dumps({"a": "mode", "v": ["full", tokens]}))


def _record() -> None:
    """The recorder thread: one connection, re-made if it drops, until the session ends."""
    from websockets.sync.client import connect
    books: dict[int, Book] = {}
    try:
        while should_run():
            try:
                want = targets()
            except Exception as e:  # noqa: BLE001
                _state["error"] = f"could not read the instrument list: {e}"
                time.sleep(30)
                continue
            if not want:
                _state["codes"] = []
                os.utime(LOCK)
                time.sleep(60)
                continue
            sess = kite.session()
            if not sess:
                break
            url = f"{WS}?api_key={get_settings().kite_api_key}&access_token={sess['access_token']}"
            try:
                with connect(url, open_timeout=15, max_size=None, ping_interval=None) as ws:
                    _send(ws, list(want))
                    _state.update(codes=sorted(v[0] for v in want.values()), error=None)
                    flushed = synced = heard = time.time()
                    while True:
                        try:
                            message = ws.recv(timeout=5)
                            heard = time.time()
                        except TimeoutError:
                            message = None
                            if time.time() - heard > 60:     # Kite sends a heartbeat every second or so
                                raise ConnectionError("the feed went quiet")
                        now = datetime.now(kite.IST)
                        for t in parse(message) if message else ():
                            who = want.get(t["token"])
                            if not who:
                                continue
                            book = books.get(t["token"])
                            today = now.date().isoformat()
                            if book is None or book.date != today:
                                book = books[t["token"]] = Book(*who, today, load(who[0], today))
                            book.apply(t, now)
                            _state["ticks"] += 1
                        if time.time() - flushed >= FLUSH_SECONDS:
                            flush(books)
                            os.utime(LOCK)
                            flushed = time.time()
                            if not should_run():
                                return
                        if time.time() - synced >= RESYNC_SECONDS:
                            synced = time.time()
                            fresh = targets()
                            _send(ws, [t for t in fresh if t not in want])
                            _send(ws, [t for t in want if t not in fresh], "unsubscribe")
                            want = fresh
                            _state["codes"] = sorted(v[0] for v in want.values())
            except Exception as e:  # noqa: BLE001  -- a dropped line, a refused token: note it and try again
                _state["error"] = str(e)[:200]
                log.warning("order flow feed: %s", e)
                flush(books)
                time.sleep(10)
    finally:
        flush(books)
        _state.update(thread=None, since=None)
        try:
            LOCK.unlink()
        except OSError:
            pass


def flush(books: dict) -> None:
    for book in books.values():
        if book.dirty:
            try:
                save(book)
            except OSError as e:
                log.warning("order flow save %s: %s", book.code, e)


def tick() -> bool:
    """Called every minute by main.py: start the recorder when the session is on and nothing is recording."""
    t = _state["thread"]
    if (t is not None and t.is_alive()) or not should_run() or not _take_lock():
        return False
    t = threading.Thread(target=_record, name="orderflow", daemon=True)
    _state.update(thread=t, since=datetime.now(kite.IST).isoformat(timespec="seconds"), ticks=0, error=None)
    t.start()
    return True


def status() -> dict:
    t = _state["thread"]
    return {"recording": bool(t is not None and t.is_alive()), "since": _state["since"], "codes": _state["codes"],
            "ticks": _state["ticks"], "error": _state["error"], "max_codes": MAX_CODES}


# ------------------------------------------------------------ live book
_quote_cache: dict[str, tuple[float, dict]] = {}


def live_quote(code: str) -> dict:
    """The order book right now for any board company, straight from Zerodha (cached 2 s)."""
    hit = _quote_cache.get(code)
    if hit and time.time() - hit[0] < 2:
        return hit[1]
    st = charts.load_index().get("companies", {}).get(code)
    if not st:
        return {"status": "unknown"}
    if not kite.configured() or not kite.session():
        return {"status": "offline"}
    ts = kite.tradingsymbols().get((st["exchange"], st["symbol"]))
    if not ts:
        return {"status": "unknown"}
    key = f"{st['exchange']}:{ts}"
    q = kite.quote([key]).get(key)
    if not q:
        return {"status": "unknown"}
    o, depth = q.get("ohlc") or {}, q.get("depth") or {}
    rows = lambda side: [[r.get("price"), r.get("quantity"), r.get("orders")] for r in depth.get(side) or []]   # noqa: E731
    ltt = q.get("last_trade_time")
    out = {"status": "live", "code": code, "symbol": st["symbol"], "exchange": st["exchange"],
           "market_open": kite.market_open(), "as_of": datetime.now(kite.IST).strftime("%H:%M:%S"),
           "ltp": q.get("last_price"), "ltq": q.get("last_quantity"), "ltt": str(ltt)[11:16] if ltt else None,
           "atp": q.get("average_price"), "vol": q.get("volume"), "tbq": q.get("buy_quantity"),
           "tsq": q.get("sell_quantity"), "open": o.get("open"), "high": o.get("high"), "low": o.get("low"),
           "prev_close": o.get("close"), "lower_circuit": q.get("lower_circuit_limit"),
           "upper_circuit": q.get("upper_circuit_limit"), "bids": rows("buy"), "asks": rows("sell")}
    _quote_cache[code] = (time.time(), out)
    if len(_quote_cache) > 200:
        _quote_cache.clear()
    return out
