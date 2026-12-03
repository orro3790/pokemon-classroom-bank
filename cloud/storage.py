"""Run shared bank rules on a consistent snapshot. Persist only changed rows in a D1 batch."""
import json
import sqlite3
from contextlib import closing

from pyodide.ffi import jsnull, to_js
from bank import SCHEMA, board, connect
from operations import update_bank

# Parent tables precede their children for foreign keys.
KEYS = {
    "people": ("id",), "classes": ("id",), "members": ("class_id", "person"),
    "pets": ("id",), "board_tabs": ("class_id",), "local_edits": ("class_id", "person"),
    "settings": ("id",), "receipts": ("id",), "roster_sources": ("period",),
}
BASE = tuple(t for t in KEYS if t not in ("receipts", "roster_sources"))
_cache = {}


def rows(db, table):
    return {tuple(row[k] for k in KEYS[table]): dict(row) for row in db.execute(f"SELECT * FROM {table}")}


def insert_rows(db, table, records):
    if records:
        cols = list(records[0])
        db.executemany(f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({','.join('?' for _ in cols)})",
                       (tuple(None if row[k] is jsnull else row[k] for k in cols) for row in records))


async def load(d1, teacher):
    rev_query = d1.prepare("SELECT revision FROM bank_revision WHERE id=1")
    rev = await rev_query.first("revision")
    cached = _cache.get(teacher)
    if cached and cached[0] == rev:
        return cached
    result = (await d1.batch(to_js([rev_query] + [d1.prepare("SELECT * FROM " + t) for t in BASE]))).to_py()
    rev = result[0]["results"][0]["revision"]
    with closing(connect(":memory:")) as db:
        db.executescript(SCHEMA)
        db.execute("ALTER TABLE classes ADD COLUMN display_title TEXT")
        for t, part in zip(BASE, result[1:]):
            insert_rows(db, t, part["results"])
        db.commit()
        cached = (rev, db.serialize())
    _cache[teacher] = cached
    return cached


def patches(d1, before, db):
    deletes, writes = [], []
    for t, old in before.items():
        current = rows(db, t)
        removed = [list(k) for k in old if k not in current]
        changed = [v for k,v in current.items() if v != old.get(k)]
        if t == "pets":
            # D1 enforces unique team slots on every row, even inside a batch.
            for pet in changed:
                previous = old.get((pet["id"],))
                if previous and (previous["person"], previous["slot"]) != (pet["person"], pet["slot"]):
                    removed.append([pet["id"]])
        if removed:
            keys = KEYS[t]
            cols = ",".join(keys)
            binds = ",".join(f"json_extract(value,'$[{i}]')" for i in range(len(keys)))
            deletes.insert(0, d1.prepare(f"DELETE FROM {t} WHERE ({cols}) IN (SELECT {binds} FROM json_each(?))")
                           .bind(json.dumps(removed)))
        if changed:
            cols = tuple(changed[0])
            source = ",".join(f"json_extract(value,'$.{c}')" for c in cols)
            updates = ",".join(f"{c}=excluded.{c}" for c in cols if c not in KEYS[t])
            conflict = "DO UPDATE SET "+updates if updates else "DO NOTHING"
            sql = (f"INSERT INTO {t} ({','.join(cols)}) SELECT {source} FROM json_each(?) WHERE true "
                   f"ON CONFLICT ({','.join(KEYS[t])}) {conflict}")
            writes.append(d1.prepare(sql).bind(json.dumps(changed, ensure_ascii=False)))
    return deletes + writes


def student_updates(db, data):
    people = data.get("people") if data.get("kind") == "group-point" else [data.get("person")]
    if data.get("kind") == "trade":
        people = [offer["person"] for offer in data["offers"]]
    if data.get("kind") == "group-point" and data.get("whole_class") is True:
        people = [r[0] for r in db.execute("SELECT person FROM members WHERE class_id=? AND active=1", (data.get("class_id"),))]
    updates = []
    for person in people:
        row = db.execute("SELECT * FROM people WHERE id=?", (person,)).fetchone()
        if row:
            pets = [dict(p) for p in db.execute("SELECT * FROM pets WHERE person=? ORDER BY slot", (person,))]
            updates.append(dict(row, pets=pets))
    return updates


async def bank_request(d1, teacher, path, data):
    for attempt in range(4):
        revision, snapshot = await load(d1, teacher)
        with closing(connect(":memory:")) as db:
            db.deserialize(snapshot)
            if path == "/api/board":
                return dict(board(db), teacher=teacher, roster_links={}, cries={})
            if path == "/api/action":
                receipt = await d1.prepare("SELECT * FROM receipts WHERE id=?").bind(data.get("request")).first()
                if receipt:
                    insert_rows(db, "receipts", [receipt.to_py()])
            if path in ("/api/roster/export", "/api/roster/apply"):
                # Monthly source CSVs stay out of board and award reads.
                if path.endswith("/export"):
                    record = db.execute("SELECT period FROM classes WHERE id=?", (data.get("class_id"),)).fetchone()
                    if record:
                        source = await d1.prepare("SELECT * FROM roster_sources WHERE period=?").bind(record[0]).first()
                        if source:
                            insert_rows(db, "roster_sources", [source.to_py()])
            if path in ("/api/roster/list", "/api/roster/column", "/api/roster/preview", "/api/roster/export"):
                return update_bank(path, db, data)
            original = {t: rows(db, t) for t in KEYS}
            try:
                result = update_bank(path, db, data)
            except ValueError:
                if await d1.prepare("SELECT revision FROM bank_revision WHERE id=1").first("revision") != revision:
                    continue
                raise
            if path == "/api/action":
                result["updates"] = student_updates(db, data)
            statements = patches(d1, original, db)
            if not statements:
                if await d1.prepare("SELECT revision FROM bank_revision WHERE id=1").first("revision") == revision:
                    return result
                continue
            # Negative revisions fail a CHECK and roll back the entire batch on a stale read.
            guard = d1.prepare("UPDATE bank_revision SET revision=CASE WHEN revision=? THEN revision+1 ELSE -1 END WHERE id=1").bind(revision)
            try:
                await d1.batch(to_js([guard, *statements]))
            except Exception:
                if await d1.prepare("SELECT revision FROM bank_revision WHERE id=1").first("revision") == revision:
                    raise
                continue
            db.execute("DELETE FROM receipts")
            db.execute("DELETE FROM roster_sources")
            db.commit()
            _cache[teacher] = (revision+1, db.serialize())
            return result
    raise RuntimeError("The bank is busy. Try again.")
