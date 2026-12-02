"""Local teacher credentials and sessions. Each account has its own roster file."""

import argparse
import getpass
import hashlib
import hmac
import secrets
import sys
import time
from contextlib import closing
from pathlib import Path

from bank import connect
from fetch_sprites import DATA

TEACHERS = ("Matt", "Steve")
SESSION_SECONDS = 12 * 60 * 60


def stores(bank, names=TEACHERS):
    if set(names) == {"Joy"}:
        return {"Joy": bank}
    return {"Matt": bank, "Steve": bank.with_name(bank.stem + ".steve.sqlite3")}


def account_store(bank):
    return bank.with_name(bank.stem + ".accounts.sqlite3")


def password_hash(password, salt):
    if not isinstance(password, str) or not 1 <= len(password) <= 256:
        raise ValueError("Enter a password of up to 256 characters.")
    return hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=64 << 20)


def new_hash(password):
    if not isinstance(password, str) or len(password) < 8:
        raise ValueError("Use at least eight characters.")
    salt = secrets.token_bytes(16)
    return salt, password_hash(password, salt)


def provision(bank, read_password=None):
    bank.parent.mkdir(parents=True, exist_ok=True)
    with closing(connect(account_store(bank))) as db, db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS accounts (
                name TEXT PRIMARY KEY COLLATE NOCASE, salt BLOB NOT NULL, digest BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY, teacher TEXT NOT NULL REFERENCES accounts(name),
                expires INTEGER NOT NULL);
        """)
        db.execute("BEGIN IMMEDIATE")
        if "change_required" not in {row["name"] for row in db.execute("PRAGMA table_info(accounts)")}:
            db.execute("ALTER TABLE accounts ADD COLUMN change_required INTEGER NOT NULL DEFAULT 0")
        names = {row["name"] for row in db.execute("SELECT name FROM accounts")}
        if read_password is None:
            if not names:
                salt = secrets.token_bytes(16)
                db.execute("INSERT INTO accounts VALUES(?,?,?,1)", ("Joy", salt, password_hash("admin", salt)))
                names.add("Joy")
        else:
            if "Joy" in names:
                raise ValueError("This is Joy’s personal bank. Choose a separate data folder for a school installation.")
            for name in TEACHERS:
                if name not in names:
                    db.execute("INSERT INTO accounts VALUES(?,?,?,0)", (name, *new_hash(read_password(name))))
                    names.add(name)
        return names


def change_required(db, teacher):
    return bool(teacher and db.execute("SELECT change_required FROM accounts WHERE name=?", (teacher,)).fetchone()[0])


def authenticated(db, username, password):
    if not isinstance(username, str):
        return None
    row = db.execute("SELECT * FROM accounts WHERE name=?", (username.strip(),)).fetchone()
    digest = password_hash(password, row["salt"] if row else bytes(16))
    return row["name"] if row and hmac.compare_digest(row["digest"], digest) else None


def token_key(token):
    return hashlib.sha256(token.encode()).hexdigest()


def identify(db, token):
    row = db.execute("SELECT teacher FROM sessions WHERE token=? AND expires>?",
                     (token_key(token), time.time())).fetchone()
    return row[0] if row else None


def issue(db, teacher, old_token):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<=? OR token=?", (time.time(), token_key(old_token)))
    db.execute("INSERT INTO sessions VALUES(?,?,?)",
               (token_key(token), teacher, int(time.time()) + SESSION_SECONDS))
    return token


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create missing local teacher accounts.")
    parser.add_argument("--db", type=Path, default=DATA / "bank.sqlite3")
    parser.add_argument("--stdin", action="store_true", help="read one password per missing account from a private pipe")
    args = parser.parse_args()
    if args.stdin and sys.stdin.isatty():
        parser.error("--stdin requires a pipe.")
    provision(args.db, lambda name: sys.stdin.readline().rstrip("\r\n") if args.stdin
              else getpass.getpass(f"Choose a local password for {name}: "))
    print("Local accounts ready.")
