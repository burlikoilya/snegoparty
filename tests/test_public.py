"""Run with python3 -m unittest discover -s tests. Does not access the network."""
import json
from http.client import HTTPResponse
import secrets
import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server
from deploy.public_config import configure


# The address is only used as synthetic Host header data.
ADDRESS = "93.184.216.34"


class PublicTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.host = secrets.token_hex(12)
        self.guest = str(secrets.randbelow(9000000000) + 1000000000)
        settings = patch.multiple(server, CODE=self.host, GUEST_CODE=self.guest,
                                  PUBLIC_IP=ADDRESS, SESSIONS={}, FAILS={},
                                  DATA=self.root, DB=self.root / "party.sqlite3")
        settings.start()
        self.addCleanup(settings.stop)
        server.init_db()

    def request(self, path, status=200, data=None, cookie="", remote="192.0.2.1",
                origin="https://" + ADDRESS, proto="https", peer="127.0.0.1", screen=False):
        headers = {"Host": ADDRESS, "X-Forwarded-Proto": proto,
                   "X-Real-IP": remote, "Cookie": cookie, "Connection": "close"}
        if screen:
            headers["X-Screen"] = "1"
        body = b""
        method = "GET"
        if data is not None:
            method = "POST"
            body = server.encode(data)
            headers.update({"Content-Type": "application/json", "Content-Length": len(body),
                            "Origin": origin})
        request = f"{method} {path} HTTP/1.0\r\n"
        request += "".join(f"{key}: {value}\r\n" for key, value in headers.items())
        client, backend = socket.socketpair()
        with client, backend:
            client.sendall((request + "\r\n").encode() + body)
            server.Handler(backend, (peer, 1234), None)
            with HTTPResponse(client) as response:
                response.begin()
                result = response.read()
                self.assertEqual(response.status, status, path)
                if response.headers.get_content_type() == "application/json":
                    result = json.loads(result)
                return result, response.headers.get("Set-Cookie", "")

    def login(self, code, **kwargs):
        data, cookie = self.request("/api/login", data={"code": code, "entry": True}, **kwargs)
        self.assertEqual(data, {"ok": True})
        self.assertNotIn(code, cookie)
        for flag in ("Secure", "HttpOnly", "SameSite=Strict", "Path=/"):
            self.assertIn(flag, cookie)
        return cookie.split(";")[0]

    def test_locked_before_login(self):
        self.assertIn(b'id="enter"', self.request("/")[0])
        for path in ("/games.json", "/app.js", "/api/state", "/api/hints"):
            self.request(path, 401)
        self.request("/api/action", 401, {"op": "reset", "confirm": True, "rev": 0})
        self.request("/api/login", 403, {"code": self.host}, proto="http")
        self.request("/api/login", 403, {"code": self.host}, origin="https://invalid.example")
        self.request("/", 403, peer="192.0.2.9")

    def test_roles_and_persistence(self):
        guest = self.login(self.guest)
        host = self.login(self.host)
        self.assertIn(b'id="catalog"', self.request("/", cookie=guest)[0])
        self.assertEqual(len(self.request("/games.json", cookie=guest)[0]), 45)
        self.request("/api/hints", 401, cookie=guest)
        self.assertEqual(len(self.request("/api/hints", cookie=host)[0]), 45)
        self.request("/api/login", 403, {"code": self.guest}, guest)
        payload = {"op": "add", "rev": 0, "names": ["Лена", "Ваня"]}
        self.request("/api/action", 401, payload, guest)
        party = self.request("/api/action", data=payload, cookie=host)[0]["state"]
        self.request("/api/action", data={"op": "score", "rev": 1, "delta": 5,
                                          "player": party["players"][0]["id"]}, cookie=host)
        server.init_db()
        for key, screen in [(guest, False), (host, True)]:
            reply = self.request("/api/state", cookie=key, screen=screen)[0]
            self.assertFalse(reply["host"])
            self.assertEqual(reply["state"]["history"], [])
            self.assertEqual(reply["state"]["players"][0]["score"], 5)
        self.assertTrue(self.request("/api/state", cookie=host)[0]["host"])
        server.SESSIONS.clear()
        self.request("/api/state", 401, cookie=guest)
        self.assertEqual(self.request("/api/state", cookie=self.login(self.host))[0]
                         ["state"]["players"][0]["score"], 5)

    def test_role_change_logout_and_expiry(self):
        guest = self.login(self.guest)
        host = self.login(self.host, cookie=guest)
        self.request("/api/state", 401, cookie=guest)
        self.request("/api/logout", data={}, cookie=host)
        self.request("/api/state", 401, cookie=host)
        stale = self.login(self.guest)
        with patch("server.time.monotonic", return_value=10**12):
            self.request("/api/state", 401, cookie=stale)

    def test_login_limit_uses_client_ip(self):
        for _ in range(10):
            self.request("/api/login", 403, {"code": "oops"})
        self.request("/api/login", 429, {"code": self.host})
        self.login(self.host, remote="192.0.2.2")

    def test_upgrade_preserves_port_and_rotates_secrets(self):
        file = self.root / "party.conf"
        file.write_text("SNEG_CODE=previous\nPORT=8082\nSNEG_BIND=0.0.0.0\n")
        for bad in ["127.0.0.1", "10.1.1.5", "domain.example", "https://" + ADDRESS, "::1"]:
            with self.assertRaises(ValueError):
                configure(file, bad, write=True)
        self.assertEqual(configure(file, ADDRESS, write=True), "8082")
        before = file.read_text()
        self.assertNotIn("previous", before)
        self.assertIn("SNEG_BIND=127.0.0.1", before)
        self.assertEqual(file.stat().st_mode & 0o777, 0o600)
        configure(file, ADDRESS, write=True)
        self.assertEqual(before, file.read_text())
        configure(file, ADDRESS, write=True, rotate=True)
        self.assertNotEqual(before, file.read_text())
