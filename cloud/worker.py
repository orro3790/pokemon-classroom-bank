"""Public HTTPS API. Only Matt and Steve have provisioned hosted identities."""
import csv
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
from http.cookies import SimpleCookie, CookieError
from urllib.parse import urlsplit

from js import Object, Uint8Array, crypto
from pyodide.ffi import to_js
from workers import Response, WorkerEntrypoint
from storage import bank_request

COOKIE = "__Host-bank"
TTL = 12 * 60 * 60
HEADERS = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Type": "application/json; charset=utf-8"}


def reply(data, status=200, cookie=None):
    headers = dict(HEADERS)
    if cookie is not None:
        headers["Set-Cookie"] = f"{COOKIE}={cookie}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={TTL if cookie else 0}"
    return Response(json.dumps(data, ensure_ascii=False), status=status, headers=headers)


def hashed(value):
    return hashlib.sha256(value.encode()).hexdigest()


def stmt(db, sql, *args):
    return db.prepare(sql).bind(*args)


async def password_digest(password, salt):
    if not isinstance(password, str) or not 1 <= len(password) <= 256:
        raise ValueError("Enter a password between 1 and 256 characters.")
    raw = Uint8Array.new(to_js(list(password.encode())))
    key = await crypto.subtle.importKey("raw", raw, "PBKDF2", False, to_js(["deriveBits"]))
    params = to_js({"name":"PBKDF2", "hash":"SHA-256", "iterations":100000,
                    "salt":Uint8Array.new(to_js(list(bytes.fromhex(salt))))}, dict_converter=Object.fromEntries)
    bits = await crypto.subtle.deriveBits(params, key, 256)
    return bytes(Uint8Array.new(bits).to_py()).hex()


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        try:
            return await self.handle(request)
        except (ValueError, TypeError, csv.Error, sqlite3.IntegrityError) as error:
            return reply({"error": str(error)}, 400)
        except Exception as error:
            # Never log a query, bound values, passwords, or roster contents.
            print("Bank request failed", type(error).__name__)
            return reply({"error": "The bank could not complete this request. Please retry."}, 503)

    async def handle(self, request):
        url = urlsplit(request.url)
        path = url.path
        if url.scheme != "https" and url.hostname not in ("127.0.0.1", "localhost", "::1"):
            if request.method not in ("GET", "HEAD"):
                return reply({"error":"Open the bank using HTTPS."}, 403)
            return Response("", status=308, headers={"Location":url._replace(scheme="https").geturl(),"Cache-Control":"no-store"})
        if path in ("/", "/index.html") and request.method in ("GET","HEAD"):
            return await self.env.ASSETS.fetch(request.url)
        if path == "/api/health":
            return reply({"app":"eie-creature-bank","edition":2,"storage":"D1"})
        writing = request.method == "POST"
        if not writing and request.method != "GET":
            return reply({"error":"Method unavailable."}, 405)
        data = {}
        if writing:
            origin = request.headers.get("Origin")
            if origin and origin != f"{url.scheme}://{url.netloc}":
                return reply({"error":"Use this bank’s address."},403)
            if not (request.headers.get("Content-Type") or "").lower().startswith("application/json"):
                return reply({"error":"Expected JSON."},415)
            if int(request.headers.get("Content-Length") or 0) > 2_000_000:
                return reply({"error":"Request too large."},413)
            raw = await request.bytes()
            if len(raw)>2_000_000: return reply({"error":"Request too large."},413)
            data = json.loads(bytes(raw))
            if not isinstance(data, dict): raise ValueError("Expected a classroom action.")
        db = self.env.AUTH
        now = int(time.time())
        cookies = SimpleCookie()
        try: cookies.load(request.headers.get("Cookie") or "")
        except CookieError: pass
        old = hashed(cookies[COOKIE].value if COOKIE in cookies else "")
        if writing and path == "/api/login":
            # Fixed window, bounded key per client. No IP or password is stored.
            client = hashed(request.headers.get("CF-Connecting-IP") or "local")
            count = await stmt(db, """INSERT INTO login_attempts VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET
                count=CASE WHEN until<=? THEN 1 ELSE count+1 END, until=CASE WHEN until<=? THEN excluded.until ELSE until END
                RETURNING count""",client,now+300,now,now).first("count")
            if count>24: return reply({"error":"Too many sign-in attempts. Try again in five minutes."},429)
            name = data.get("username")
            row = await stmt(db,"SELECT * FROM teachers WHERE name=? COLLATE NOCASE",name.strip() if isinstance(name,str) else "").first()
            account = row.to_py() if row else {}
            digest = await password_digest(data.get("password"), account.get("salt","00"*16))
            if not hmac.compare_digest(digest,account.get("digest","")):
                return reply({"error":"Check your username and password."},401)
            token = secrets.token_urlsafe(32)
            await db.batch(to_js([
                stmt(db,"DELETE FROM sessions WHERE expires<=? OR token=?",now,old),
                stmt(db,"DELETE FROM login_attempts WHERE client=? OR until<=?", client,now),
                stmt(db,"INSERT INTO sessions SELECT ?,name,?,epoch FROM teachers WHERE name=? AND digest=?",hashed(token),now+TTL,account["name"],digest)
            ]))
            return reply({"teacher":account["name"],"change_password":bool(account["change_required"])},cookie=token)
        row = await stmt(db,"""SELECT t.* FROM sessions s JOIN teachers t ON t.name=s.teacher
               WHERE s.token=? AND s.expires>? AND s.epoch=t.epoch""",old,now).first()
        account = row.to_py() if row else {}
        name = account.get("name")
        if request.headers.get("X-Bank-Teacher") not in (None,"",name):
            return reply({"error":"Sign in again."},401)
        setup = bool(account.get("change_required",0))
        if not writing and path == "/api/session": return reply({"teacher":name,"change_password":setup})
        if name not in ("Matt","Steve"): return reply({"error":"Please sign in."},401)
        if writing and path == "/api/logout":
            await stmt(db,"DELETE FROM sessions WHERE token=?",old).run()
            return reply({},cookie="")
        if writing and path == "/api/password":
            if not setup and not hmac.compare_digest(await password_digest(data.get("current"),account["salt"]),account["digest"]):
                raise ValueError("Check the current password.")
            password = data.get("password")
            if not isinstance(password,str) or len(password)<8: raise ValueError("Use at least eight characters.")
            salt = secrets.token_hex(16)
            digest = await password_digest(password,salt)
            token = secrets.token_urlsafe(32)
            updates = await db.batch(to_js([
                stmt(db,"UPDATE teachers SET salt=?,digest=?,change_required=0,epoch=epoch+1 WHERE name=? AND epoch=?",salt,digest,name,account["epoch"]),
                stmt(db,"DELETE FROM sessions WHERE teacher=? AND epoch<=?",name,account["epoch"]),
                stmt(db,"INSERT INTO sessions SELECT ?,name,?,epoch FROM teachers WHERE name=? AND digest=?",hashed(token),now+TTL,name,digest)
            ]))
            if not updates.to_py()[0]["meta"]["changes"]: return reply({"error":"Sign in again."},401)
            return reply({},cookie=token)
        if setup: return reply({"error":"Choose your own password first."},403)
        if (not writing) != (path == "/api/board"): return reply({"error":"Unknown operation."},404)
        binding = self.env.MATT if name=="Matt" else self.env.STEVE
        return reply(await bank_request(binding,name,path,data))
