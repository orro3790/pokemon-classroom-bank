"""Start the local classroom bank with python server.py --open."""

import argparse
import csv
import gzip
import hashlib
from http.cookies import CookieError, SimpleCookie
import json
import mimetypes
import re
import sqlite3
import sys
import webbrowser
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen

import accounts
from bank import ROOT, board, connect, initialize, sync_roster
from fetch_sprites import ART, DATA, SPRITES_REVISION
from operations import update_bank

PUBLIC = ROOT / "public"


def roster_links(folder):
    path = folder / "roster-links.json"
    if not path.is_file():
        return {}
    try:
        links = json.loads(path.read_text(encoding="utf-8"))
        return {
            period: url for period, url in links.items()
            if re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", period)
            and isinstance(url, str) and url.startswith("https://")
        }
    except (OSError, ValueError, AttributeError):
        print(f"Skipping unreadable roster links in {path}.", file=sys.stderr)
        return {}


class ClassroomHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def session_token(self):
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get("Cookie", ""))
        except CookieError:
            return ""
        value = cookies.get(self.server.cookie_name)
        return value.value if value else ""

    def teacher(self, db):
        name = accounts.identify(db, self.session_token())
        expected = self.headers.get("X-Bank-Teacher")
        if expected and expected != name:
            return None
        return name

    def cookie(self, token):
        age = accounts.SESSION_SECONDS if token else 0
        self.session_cookie = f"{self.server.cookie_name}={token}; Path=/api/; Max-Age={age}; HttpOnly; SameSite=Strict"

    def send_bytes(self, status, data, content_type, cache="no-store"):
        compressed = len(data) > 2048 and ("json" in content_type or "javascript" in content_type or "css" in content_type or "html" in content_type)
        accept = self.headers.get("Accept-Encoding", "").split(",")
        use_gzip = compressed and "gzip" in (v.strip() for v in accept)
        if use_gzip:
            data = gzip.compress(data, compresslevel=4, mtime=0)
        self.send_response(status)
        if compressed:
            self.send_header("Vary", "Accept-Encoding")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        if getattr(self, "session_cookie", None):
            self.send_header("Set-Cookie", self.session_cookie)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        )
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass

    def send_json(self, value, status=200):
        self.send_bytes(
            status,
            json.dumps(value, ensure_ascii=False).encode(),
            "application/json; charset=utf-8",
        )

    def allowed(self):
        return self.headers.get("Host") in {
            f"127.0.0.1:{self.server.server_port}",
            f"localhost:{self.server.server_port}",
        }

    def do_GET(self):
        if not self.allowed():
            return self.send_json({"error": "Open the local classroom address."}, 403)
        path = urlsplit(self.path).path
        if path == "/api/health":
            return self.send_json({"app": "eie-creature-bank", "edition": 2})
        if path.startswith("/api/"):
            with closing(connect(self.server.accounts)) as auth:
                teacher = self.teacher(auth)
                setup = accounts.change_required(auth, teacher)
            if path == "/api/session":
                return self.send_json({"teacher": teacher, "change_password": setup})
            if not teacher:
                return self.send_json({"error": "Please sign in."}, 401)
            if setup:
                return self.send_json({"error": "Choose your own password first."}, 403)
            if path == "/api/board":
                with closing(connect(self.server.banks[teacher])) as db:
                    db.execute("BEGIN")
                    return self.send_json({**board(db), "teacher": teacher,
                                           "cries": self.server.cries,
                                           "roster_links": self.server.roster_links if teacher == "Matt" else {}})
            return self.send_json({"error": "Unknown operation."}, 404)
        prefix = f"/v/{self.server.version}/"
        versioned = path.startswith(prefix)
        if versioned:
            path = "/" + path[len(prefix):]
        if path in ("/", "/index.html"):
            html = (PUBLIC / "index.html").read_bytes().replace(b"__ASSET_BASE__", prefix.encode())
            return self.send_bytes(200, html, "text/html; charset=utf-8")
        root = PUBLIC
        key = path.lstrip("/")
        if path.startswith("/sprites/"):
            root, key = ART, path[len("/sprites/"):]
            if not re.fullmatch(r"[0-9]+(-shiny)?\.(gif|png)", key):
                return self.send_json({"error": "File unavailable."}, 404)
        elif path.startswith("/cries/"):
            root, key = self.server.cry_folder, path[len("/cries/"):]
            revision = self.server.cries.get(key[:-4])
            versioned = bool(revision) and parse_qs(urlsplit(self.path).query).get("v") == [revision]
            if not re.fullmatch(r"[1-9][0-9]{0,3}\.ogg", key) or not revision:
                return self.send_json({"error": "File unavailable."}, 404)
        dest = (root / key).resolve()
        if (
            not dest.is_relative_to(root.resolve())
            or not dest.is_file()
            or dest.suffix
            not in {".woff2", ".html", ".js", ".css", ".gif", ".png", ".ico", ".json", ".webp", ".svg", ".ogg"}
        ):
            return self.send_json({"error": "File unavailable."}, 404)
        self.send_bytes(
            200,
            dest.read_bytes(),
            mimetypes.guess_type(dest.name)[0] or "application/octet-stream",
            "public, max-age=31536000, immutable" if versioned else "no-cache",
        )

    def do_POST(self):
        origin = self.headers.get("Origin")
        if not self.allowed() or (
            origin and origin != "http://" + self.headers["Host"]
        ):
            return self.send_json({"error": "Use the local classroom board."}, 403)
        if self.headers.get_content_type() != "application/json":
            return self.send_json({"error": "Expected JSON."}, 415)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 2_000_000:
                raise ValueError(
                    "The roster file exceeds the 2 MB import limit or the request is empty."
                )
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise TypeError("Expected a classroom action.")
            with closing(connect(self.server.accounts)) as auth, auth:
                auth.execute("BEGIN IMMEDIATE")
                if self.path == "/api/login":
                    teacher = accounts.authenticated(auth, data.get("username"), data.get("password"))
                    if not teacher:
                        return self.send_json({"error": "Check your username and password."}, 401)
                    self.cookie(accounts.issue(auth, teacher, self.session_token()))
                    auth.commit()
                    return self.send_json({"teacher": teacher, "change_password": accounts.change_required(auth, teacher)})
                teacher = self.teacher(auth)
                if not teacher:
                    return self.send_json({"error": "Please sign in."}, 401)
                if self.path == "/api/logout":
                    auth.execute("DELETE FROM sessions WHERE token=?", (accounts.token_key(self.session_token()),))
                    self.cookie("")
                    auth.commit()
                    return self.send_json({})
                if self.path == "/api/password":
                    if not accounts.change_required(auth, teacher) and not accounts.authenticated(auth, teacher, data.get("current")):
                        raise ValueError("Check the current password.")
                    salt, digest = accounts.new_hash(data.get("password"))
                    auth.execute("UPDATE accounts SET salt=?,digest=?,change_required=0 WHERE name=?", (salt, digest, teacher))
                    auth.execute("DELETE FROM sessions WHERE teacher=?", (teacher,))
                    self.cookie(accounts.issue(auth, teacher, self.session_token()))
                    auth.commit()
                    return self.send_json({})
                if accounts.change_required(auth, teacher):
                    return self.send_json({"error": "Choose your own password first."}, 403)
                with closing(connect(self.server.banks[teacher])) as db, db:
                    db.execute("BEGIN IMMEDIATE")
                    result = update_bank(self.path, db, data)
            self.send_json(result)
        except (ValueError, TypeError, csv.Error) as e:
            self.send_json({"error": str(e)}, 400)
        except sqlite3.Error:
            self.send_json(
                {
                    "error": "Could not save to the bank. Check free disk space and try again."
                },
                503,
            )



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--open", action="store_true", help="open the board in your browser"
    )
    parser.add_argument("--port", default=8765, type=int)
    parser.add_argument("--db", type=Path, default=DATA / "bank.sqlite3")
    parser.add_argument(
        "--import-csv",
        type=Path,
        action="append",
        default=[],
        help="apply a complete monthly roster before serving",
    )
    args = parser.parse_args()
    address = f"http://127.0.0.1:{args.port}"
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), ClassroomHandler)
    except OSError:
        if args.open and not args.import_csv:
            try:
                with urlopen(address + "/api/health", timeout=2) as r:
                    running = json.load(r)
                    if running.get("app") == "eie-creature-bank" and running.get("edition") == 2:
                        webbrowser.open(address)
                        return
            except OSError:
                pass
        sys.exit(f"Port {args.port} is in use.")
    with server:
        names = accounts.provision(args.db)
        server.banks = accounts.stores(args.db.resolve(), names)
        server.accounts = accounts.account_store(args.db.resolve())
        for teacher, path in server.banks.items():
            initialize(path, practice=teacher == "Matt")
        server.cookie_name = f"bank_session_{server.server_port}"
        server.cry_folder = args.db.parent / "cleared-cries"
        server.cries = {p.stem: hashlib.sha256(p.read_bytes()).hexdigest()[:16]
                        for p in server.cry_folder.glob("*.ogg") if re.fullmatch(r"[1-9][0-9]{0,3}", p.stem)}
        digest = hashlib.sha256(SPRITES_REVISION.encode())
        for p in sorted(PUBLIC.rglob("*")):
            if p.is_file():
                digest.update(p.name.encode())
                digest.update(p.read_bytes())
        server.version = digest.hexdigest()[:16]
        with closing(connect(args.db)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            for path in args.import_csv:
                raw = path.read_text(encoding="utf-8-sig")
                preview = sync_roster(db, raw)
                sync_roster(db, raw, preview["token"])
                print(f"Imported {preview['period']}: {preview['active']} enrollments.")
        server.roster_links = roster_links(args.db.parent)
        print(address, flush=True)
        if args.open:
            webbrowser.open(address)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
