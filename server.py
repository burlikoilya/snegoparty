#!/usr/bin/env python3
"""Снегопати. Сервер одной вечеринки для локальной сети или за nginx."""
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import ipaddress
import os
from pathlib import Path
import secrets
import sqlite3
import sys
import threading
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))  # The systemd unit starts Python in isolated mode.
import rounds
from rounds import BadRequest, number, require

DATA = Path(os.getenv("SNEG_DATA", ROOT / "data"))
DB = DATA / "party.sqlite3"
TYPES = {".mp3": "audio/mpeg", ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".js": "text/javascript; charset=utf-8", ".json": "application/json",
         ".svg": "image/svg+xml", ".ttf": "font/ttf", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8"}
FILES = {"/" + p.name: (p.read_bytes(), TYPES[p.suffix]) for p in (ROOT / "public").iterdir()
         if p.is_file() and p.suffix in TYPES}
FILES["/"] = FILES["/index.html"]
GAMES = {g["id"]: g for g in json.loads(FILES["/games.json"][0])}
CODE = os.getenv("SNEG_CODE", "")
PUBLIC_IP = os.getenv("SNEG_PUBLIC_IP", "")
GUEST_CODE = os.getenv("SNEG_GUEST_CODE", "")
COOKIE = "__Host-snegoparty"
LIFETIME = 24 * 3600
SESSIONS = {}
LOGIN_FILES = frozenset(("/login.js", "/style.css", "/hero.webp", "/snow.svg",
                         "/Manrope_400Regular.ttf", "/Manrope_700Bold.ttf"))
TOKEN = secrets.token_urlsafe(32)
AUTH_LOCK = threading.Lock()
FAILS = {}
MAX_PLAYERS = 100

def now():
    return time.time_ns() // 1_000_000

def blank():
    return dict(rev=0, players=[], active=None, played=[], history=[], timer=None)

def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()

HINTS = {gid: g.pop("hint") for gid, g in GAMES.items()}
rounds.configure(HINTS)
FILES["/games.json"] = (encode(list(GAMES.values())), "application/json; charset=utf-8")
LAN = tuple(map(ipaddress.ip_network, (
    "127.0.0.0/8", "192.168.0.0/16", "172.16.0.0/12", "10.0.0.0/8", "169.254.0.0/16"
)))

def local_address(addr):
    ip = ipaddress.ip_address(addr)
    return any(ip in network for network in LAN)

def init_db():
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS party (id INTEGER PRIMARY KEY, body BLOB NOT NULL)")
        db.execute("INSERT OR IGNORE INTO party VALUES(1,?)", (encode(blank()),))

def clean_name(value, players):
    require(isinstance(value, str))
    name = " ".join(value.split())
    require(name.isprintable() and 1 <= len(name) <= 32, "Введите имя от 1 до 32 символов.")
    require(all(p["name"].casefold() != name.casefold() for p in players),
            f"Имя «{name}» уже занято. Добавьте инициал или прозвище.")
    return name

def find_player(s, uid):
    player = next((p for p in s["players"] if p["id"] == uid), None)
    require(player, "Участник уже удалён.", 409)
    return player

def change_score(p, delta):
    require(abs(p["score"] + delta) <= 999999, "Достигнут предел счёта.")
    p["score"] += delta

def mutate(s, arg):
    op = arg.get("op")
    players = s["players"]
    active = s["active"]
    log = s["history"]
    def award(uid, delta):
        p = find_player(s, uid)
        change_score(p, delta)
        log.insert(0, dict(id=secrets.token_hex(8), player=p["id"], delta=delta,
                           game=active, at=now()))
        del log[200:]

    if active and rounds.stage(s, now()) == "done":
        rounds.reveal(s, now())
    if op == "round":
        require(active and arg.get("game") == active, "Игра изменилась.", 409)
        rounds.action(s, arg, now(), award)
    elif op == "add":
        items = arg.get("names")
        require(isinstance(items, list) and items, "Введите имя участника.")
        require(len(players) + len(items) <= MAX_PLAYERS, "Можно добавить до 100 участников.")
        for value in items:
            players.append(dict(id=secrets.token_hex(8), name=clean_name(value, players), score=0))
    elif op in ("remove", "rename"):
        p = find_player(s, arg.get("player"))
        if op == "rename":
            p["name"] = clean_name(arg.get("name"), [q for q in players if q is not p])
        else:
            players.remove(p)
            s["history"] = [h for h in log if h["player"] != p["id"]]
    elif op == "score":
        require(arg.get("game") == active, "Текущая игра изменилась. Проверьте счёт.", 409)
        delta = number(arg.get("delta"), -9999, 9999)
        require(delta, "Укажите ненулевое число.")
        award(arg.get("player"), delta)
    elif op == "undo":
        entry = next((h for h in log if h["id"] == arg.get("entry")), None)
        require(entry, "Запись уже отменена или недоступна.", 409)
        change_score(find_player(s, entry["player"]), -entry["delta"])
        log.remove(entry)
    elif op == "start":
        require(active is None, "Сначала завершите текущую игру.", 409)
        game = number(arg.get("game"), 1, 45)
        require(game in GAMES)
        seconds = GAMES[game]["seconds"]
        s["active"] = game
        s["timer"] = dict(duration=seconds, left=seconds * 1000, end=None)
        rounds.make(s)
    elif op in ("finish", "cancel", "timer"):
        require(active is not None and arg.get("game") == active, "Эта игра уже не идёт.", 409)
        if op == "timer":
            timer = s["timer"]
            action = arg.get("action")
            if action == "run" and not timer["end"]:
                rounds.timer_change(s, action)
            if action == "reset":
                duration = number(arg.get("duration"), 1, 3600)
                timer.update(duration=duration, end=None, left=duration * 1000)
            elif action == "pause":
                require(timer["end"], "Таймер уже остановлен.", 409)
                timer.update(left=max(0, timer["end"] - now()), end=None)
            elif action == "run":
                require(not timer["end"] or timer["end"] <= now(), "Таймер уже запущен.", 409)
                restart = timer["end"] or not timer["left"]
                left = timer["duration"] * 1000 if restart else timer["left"]
                timer.update(end=now() + left, left=left)
            else:
                raise BadRequest("Нет такого действия.")
            if action != "run":
                rounds.timer_change(s, action)
        else:
            if op == "finish" and active not in s["played"]:
                s["played"].append(active)
            s["active"] = s["timer"] = None
    elif op == "reset":
        require(arg.get("confirm") is True)
        for p in players:
            p["score"] = 0
        s.update(active=None, played=[], history=[], timer=None)
        if arg.get("clear") is True:
            s["players"] = []
    else:
        raise BadRequest("Нет такой команды.")
    if active and op in ("add", "remove", "rename"):
        r = s["round"]
        if r["phase"] == "ready" and active in (1, 5, 14, 28, 39, 43, 45) and not r.get("local"):
            r["number"] -= 1
            rounds.make(s)
        elif r["phase"] == "ready" and active in rounds.TURNS and players:
            ids = [p["id"] for p in players]
            if r.get("turn") not in ids:
                r["turn"] = ids[0]
            if active in rounds.PAIRS:
                r["partner"] = next((uid for uid in ids if uid != r["turn"]), None)
    if not s["active"]:
        s.pop("round", None)
        s.pop("_play", None)
    s["rev"] += 1

def access(arg=None, host=False):
    with closing(sqlite3.connect(DB, timeout=5)) as db, db:
        if arg is not None:
            db.execute("BEGIN IMMEDIATE")
        state = json.loads(db.execute("SELECT body FROM party WHERE id=1").fetchone()[0])
        # Upgrade an already running game on the first request after an update.
        if state["active"] and not state.get("round"):
            if arg is None:
                db.execute("BEGIN IMMEDIATE")
                state = json.loads(db.execute("SELECT body FROM party WHERE id=1").fetchone()[0])
            if state["active"] and not state.get("round"):
                previous = dict(state["timer"])
                rounds.make(state)
                if previous["end"]:
                    rounds.timer_change(state, "run")
                state["timer"] = previous
                db.execute("UPDATE party SET body=? WHERE id=1", (encode(state),))
        if arg is not None:
            require(arg.get("rev") == state["rev"], "Данные изменились на другом экране. Проверьте и повторите.", 409)
            mutate(state, arg)
            db.execute("UPDATE party SET body=? WHERE id=1", (encode(state),))
        stamp = now()
        rounds.project(state, host, stamp)
        if not host:
            state["history"] = []
        return dict(state=state, host=host, now=stamp, protected=bool(PUBLIC_IP))

def authenticate(ip, code, allow_guest=False):
    with AUTH_LOCK:
        stamp = time.monotonic()
        if len(FAILS) >= 4096:
            for key, times in list(FAILS.items()):
                if times[-1] <= stamp - 60:
                    del FAILS[key]
            require(ip in FAILS or len(FAILS) < 4096, "Попробуйте через минуту.", 429)
        failures = [t for t in FAILS.get(ip, []) if t > stamp - 60]
        require(len(failures) < 10, "Слишком много попыток. Подождите минуту.", 429)
        value = code.encode() if isinstance(code, str) else b""
        host = bool(CODE) and secrets.compare_digest(CODE.encode(), value)
        guest = allow_guest and bool(GUEST_CODE) and secrets.compare_digest(GUEST_CODE.encode(), value)
        if not host and not guest:
            FAILS[ip] = failures + [stamp]
            raise BadRequest("Неверный код." if allow_guest else "Неверный код ведущего.", 403)
        FAILS.pop(ip, None)
        return host

def session_id(header):
    cookies = SimpleCookie()
    try:
        cookies.load(header)
    except CookieError:
        return ""
    return cookies[COOKIE].value if COOKIE in cookies else ""

def session_role(key):
    with AUTH_LOCK:
        deadline, role = SESSIONS.get(key, (0, None))
        if deadline <= time.monotonic():
            SESSIONS.pop(key, None)
            return None
        return role

def session_cookie(old_key, host=None):
    """Only session identifiers leave the server. Rotate on login and revoke on logout."""
    with AUTH_LOCK:
        SESSIONS.pop(old_key, None)
        key, age = "", 0
        if host is not None:
            stamp = time.monotonic()
            for sid, (deadline, _) in list(SESSIONS.items()):
                if deadline <= stamp:
                    del SESSIONS[sid]
            require(len(SESSIONS) < 512, "Слишком много открытых сеансов.", 429)
            key, age = secrets.token_urlsafe(32), LIFETIME
            SESSIONS[key] = (stamp + age, host)
    return f"{COOKIE}={key}; Path=/; Max-Age={age}; Secure; HttpOnly; SameSite=Strict"

class Handler(BaseHTTPRequestHandler):
    server_version = "Snegoparty"
    sys_version = ""
    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def send_data(self, status, data, mime="application/json; charset=utf-8", etag=None, cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        self.send_header("Cache-Control", "no-cache" if etag else "no-store")
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        if etag:
            self.send_header("ETag", etag)
        if status != 304:
            self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD" and data:
            self.wfile.write(data)

    def handle_route(self):
        path = urlsplit(self.path).path
        ip = self.client_address[0]
        cookie = None
        if PUBLIC_IP:
            require(ip == "127.0.0.1", "Нет доступа.", 403)
            if path == "/api/health" and self.command == "GET":
                return self.send_data(200, encode({"protected": True}))
            require(self.headers.get("Host") == PUBLIC_IP and
                    self.headers.get("X-Forwarded-Proto") == "https", "Требуется HTTPS.", 403)
            ip = str(ipaddress.IPv4Address(self.headers.get("X-Real-IP", "")))
            if self.command == "POST":
                origin = self.headers.get("Origin")
                require(origin in (None, "https://" + PUBLIC_IP), "Запрос отклонён.", 403)
            sid = session_id(self.headers.get("Cookie", ""))
            host = session_role(sid)
            if host is None and path != "/api/login":
                if self.command != "POST" and path in ("/", "/index.html"):
                    return self.send_data(200, *FILES["/login.html"])
                if self.command == "POST" or path not in LOGIN_FILES:
                    return self.send_data(401, encode({"login": True, "error": "Войдите на вечеринку."}))
        else:
            host = secrets.compare_digest(self.headers.get("Authorization", "").encode(), ("Bearer " + TOKEN).encode())
        if self.command == "POST":
            require(path in ("/api/login", "/api/action", "/api/logout"), "Адрес не найден.", 404)
            require(self.headers.get_content_type() == "application/json", "Ожидается JSON.", 415)
            n = int(self.headers.get("Content-Length", 0))
            require(0 < n <= 16384, "Неверный размер запроса.", 413)
            data = json.loads(self.rfile.read(n).decode())
            require(isinstance(data, dict))
            if path == "/api/login":
                entry = bool(PUBLIC_IP) and data.get("entry") is True
                host = authenticate(ip, data.get("code"), allow_guest=entry)
                if PUBLIC_IP:
                    cookie = session_cookie(sid, host)
                    reply = {"ok": True} if entry else access(host=host)
                else:
                    reply = dict(token=TOKEN, **access(host=True))
            elif path == "/api/logout":
                require(PUBLIC_IP, "Адрес не найден.", 404)
                cookie = session_cookie(sid)
                reply = {"ok": True}
            else:
                require(host, "Войдите как ведущий.", 401)
                reply = access(data, host=True)
            self.send_data(200, encode(reply), cookie=cookie)
        elif path == "/api/state":
            self.send_data(200, encode(access(host=host and not self.headers.get("X-Screen"))))
        elif path == "/api/hints":
            require(host, "Войдите как ведущий.", 401)
            self.send_data(200, encode(HINTS))
        elif path in FILES and path != "/login.html":
            data, mime = FILES[path]
            if PUBLIC_IP and path not in LOGIN_FILES:
                return self.send_data(200, data, mime)
            tag = '"' + str(hash(data)) + '"'
            if self.headers.get("If-None-Match") == tag:
                self.send_data(304, b"", mime, tag)
            else:
                self.send_data(200, data, mime, tag)
        else:
            raise BadRequest("Адрес не найден.", 404)

    def do_GET(self):
        try:
            self.handle_route()
        except BadRequest as err:
            self.send_data(err.status, encode({"error": str(err)}))
        except (ValueError, RecursionError, UnicodeError):
            self.send_data(400, encode({"error": "Проверьте формат запроса."}))
        except sqlite3.Error as err:
            self.log_error("SQLite: %s", err)
            self.send_data(503, encode({"error": "Ошибка базы данных. Проверьте журнал службы."}))
        except (ConnectionError, TimeoutError):
            pass
    do_HEAD = do_POST = do_GET

    def log_request(self, code="-", size="-"):
        if isinstance(code, int) and code >= 500:
            super().log_request(code, size)

class Server(ThreadingHTTPServer):
    request_queue_size = 64
    slots = threading.BoundedSemaphore(32)

    def verify_request(self, request, client_address):
        return client_address[0] == "127.0.0.1" if PUBLIC_IP else local_address(client_address[0])

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

if __name__ == "__main__":
    os.umask(0o077)
    init_db()
    bind = os.getenv("SNEG_BIND", "127.0.0.1")
    port = int(os.getenv("PORT", "8080"))
    if PUBLIC_IP:
        if (bind != "127.0.0.1" or not ipaddress.IPv4Address(PUBLIC_IP).is_global
                or len(GUEST_CODE) < 10 or len(CODE) < 16 or GUEST_CODE == CODE):
            sys.exit("Проверьте IP, привязку к 127.0.0.1 и два разных кода в настройках HTTPS.")
    elif GUEST_CODE:
        sys.exit("При наличии гостевого кода требуется SNEG_PUBLIC_IP.")
    if not CODE:
        CODE = str(secrets.randbelow(90000000) + 10000000)
        print(f"Код ведущего на этот запуск: {CODE}", flush=True)
    if len(CODE) < 8:
        sys.exit("Код ведущего должен содержать не менее 8 символов.")
    with Server((bind, port), Handler) as server:
        print(f"Снегопати · http://{bind}:{port}", flush=True)
        server.serve_forever()

