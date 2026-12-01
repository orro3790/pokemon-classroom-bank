"""Start the local classroom bank with python server.py --open."""

import argparse
import csv
import json
import mimetypes
import re
import sqlite3
import sys
import webbrowser
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

from bank import ROOT, board, change, connect, initialize, sync_roster
from fetch_sprites import ART, DATA
from roster import classroom, edit_member, export_period, import_class, roster, roster_column

PUBLIC = ROOT / "public"


def roster_links():
    path = DATA / "roster-links.json"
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

    def send_bytes(self, status, data, content_type, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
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
            return self.send_json({"app": "eie-creature-bank"})
        if path == "/api/board":
            with closing(connect(self.server.database)) as db:
                db.execute("BEGIN")
                return self.send_json({**board(db), "roster_links": getattr(self.server, "roster_links", {})})
        if path == "/":
            path = "/index.html"
        root = ART if path.startswith("/sprites/") else PUBLIC
        key = path.removeprefix("/sprites/") if root == ART else path.lstrip("/")
        dest = (root / key).resolve()
        if (
            not dest.is_relative_to(root.resolve())
            or not dest.is_file()
            or dest.suffix
            not in {".woff2", ".html", ".js", ".css", ".gif", ".png", ".ico", ".json"}
        ):
            return self.send_json({"error": "File unavailable."}, 404)
        self.send_bytes(
            200,
            dest.read_bytes(),
            mimetypes.guess_type(dest.name)[0] or "application/octet-stream",
            "private, max-age=86400" if root == ART else "no-cache",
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
            with closing(connect(self.server.database)) as db, db:
                db.execute("BEGIN IMMEDIATE")
                if self.path == "/api/action":
                    result = change(db, data)
                elif self.path == "/api/roster/column":
                    result = roster_column(data.get("csv"), data.get("column"))
                elif self.path == "/api/roster/class":
                    result = import_class(db, data)
                elif self.path == "/api/roster/preview":
                    result = sync_roster(db, data.get("csv"))
                elif self.path == "/api/roster/apply":
                    if not data.get("token"):
                        raise ValueError("Preview the complete roster first.")
                    result = sync_roster(db, data.get("csv"), data["token"])
                elif self.path == "/api/roster/list":
                    result = roster(db, data.get("class_id"))
                elif self.path == "/api/roster/edit":
                    result = edit_member(db, data)
                elif self.path == "/api/roster/export":
                    result = export_period(db, data.get("class_id"))
                elif self.path == "/api/tabs":
                    cid = classroom(db, data.get("class_id"))["id"]
                    if data.get("show") is True:
                        db.execute("INSERT OR IGNORE INTO board_tabs VALUES(?)", (cid,))
                    else:
                        if not db.execute(
                            "SELECT 1 FROM board_tabs LIMIT 1"
                        ).fetchone():
                            db.execute(
                                "INSERT INTO board_tabs SELECT id FROM classes WHERE visible=1"
                            )
                        if (
                            db.execute(
                                "SELECT COUNT(*) FROM board_tabs t JOIN classes c ON c.id=t.class_id WHERE c.visible=1"
                            ).fetchone()[0]
                            < 2
                        ):
                            raise ValueError("Keep one class open.")
                        db.execute("DELETE FROM board_tabs WHERE class_id=?", (cid,))
                    result = {}
                elif self.path == "/api/settings":
                    a, b = data.get("first"), data.get("second")
                    if not all(type(n) is int for n in (a, b)) or not 2 <= a < b <= 100:
                        raise ValueError(
                            "Choose two increasing evolution levels between 2 and 100."
                        )
                    db.execute("UPDATE settings SET first=?,second=?", (a, b))
                    result = {"first": a, "second": b}
                else:
                    return self.send_json({"error": "Unknown operation."}, 404)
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
                    if json.load(r).get("app") == "eie-creature-bank":
                        webbrowser.open(address)
                        return
            except OSError:
                pass
        sys.exit(f"Port {args.port} is in use.")
    with server:
        initialize(args.db)
        with closing(connect(args.db)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            for path in args.import_csv:
                raw = path.read_text(encoding="utf-8-sig")
                preview = sync_roster(db, raw)
                sync_roster(db, raw, preview["token"])
                print(f"Imported {preview['period']}: {preview['active']} enrollments.")
        server.database = args.db
        server.roster_links = roster_links()
        print(address, flush=True)
        if args.open:
            webbrowser.open(address)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
