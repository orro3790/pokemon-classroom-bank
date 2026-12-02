"""In-class roster corrections and monthly CSV exports."""

import csv
import io
import re
import secrets
import unicodedata
import uuid
from datetime import date

from bank import HEADERS, new_pet, roster_reader


def roster_column(raw, column=None):
    """Read the teacher's own CSV or TSV with an arbitrary header row."""
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("Choose a CSV or TSV with a header row.")
    raw = raw.lstrip("\ufeff")
    try:
        dialect = csv.Sniffer().sniff(raw[:8192], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(raw), dialect)
    headers = [s.strip() for s in next(reader)]
    if column is None:
        return {"columns": headers}
    if type(column) is not int or not 0 <= column < len(headers):
        raise ValueError("Choose the column containing the student names.")
    return {"names": [row[column].strip() for row in reader if len(row) > column and row[column].strip()]}


def import_class(db, data):
    """Add only new names to one school class. The caller holds the write transaction."""
    title = data.get("title", "")
    period = data.get("period") or date.today().strftime("%Y-%m")
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 64:
        raise ValueError("Enter a class name between 1 and 64 characters.")
    if not isinstance(period, str) or not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", period):
        raise ValueError("Choose a month for this class.")
    names = data.get("names")
    if not isinstance(names, list):
        raise ValueError("Enter one student name per line.")
    unique = {}
    for raw in names:
        if not isinstance(raw, str):
            raise ValueError("Enter one student name per line.")
        name = unicodedata.normalize("NFC", raw.strip())
        if not name:
            continue
        if len(name) > 64 or any(ord(ch) < 32 for ch in name):
            raise ValueError("Each line needs one display name, up to 64 characters.")
        key = name.casefold()
        if key in unique:
            raise ValueError(f"“{name}” occurs twice. Add a distinguishing initial or nickname.")
        unique[key] = name
    cid = db.execute(
        """SELECT id FROM classes WHERE period=? AND title=? COLLATE NOCASE AND days='School class'""",
        (period, title.strip()),
    ).fetchone()
    if cid:
        cid = cid["id"]
        db.execute("UPDATE classes SET visible=1 WHERE id=?", (cid,))
    else:
        cid = db.execute(
            """INSERT INTO classes(id,period,title,days,time,status,position)
               VALUES (?,?,?,'School class','','Class',
                       (SELECT COALESCE(MAX(position),-1)+1 FROM classes WHERE period=?))""",
            (secrets.randbits(46) + (1 << 46), period, title.strip(), period),
        ).lastrowid
    existing = {
        unicodedata.normalize("NFC", m["name"]).casefold()
        for m in db.execute("SELECT name FROM members WHERE class_id=?", (cid,))
    }
    added = 0
    for key, name in unique.items():
        if key not in existing:
            edit_member(db, {"class_id": cid, "kind": "add", "person": f"FC-{uuid.uuid4()}", "name": name})
            added += 1
    if db.execute("SELECT 1 FROM board_tabs LIMIT 1").fetchone():
        db.execute("INSERT OR IGNORE INTO board_tabs VALUES(?)", (cid,))
    return {"class_id": cid, "added": added, "existing": len(unique) - added}


def classroom(db, cid):
    c = db.execute("SELECT * FROM classes WHERE id=? AND visible=1", (cid,)).fetchone()
    if c is None:
        raise ValueError("Open an available class first.")
    return c


def roster(db, cid):
    c = classroom(db, cid)
    rows = db.execute(
        "SELECT person,name,active FROM members WHERE class_id=? ORDER BY active DESC,position,person",
        (c["id"],),
    )
    return {"students": [dict(r) for r in rows]}


def edit_member(db, data):
    cid, person, kind = data.get("class_id"), data.get("person"), data.get("kind")
    c = classroom(db, cid)
    member = db.execute(
        "SELECT * FROM members WHERE class_id=? AND person=?", (cid, person)
    ).fetchone()
    name = data.get("name", "")
    if kind in ("add", "rename"):
        if (
            not isinstance(name, str)
            or not name.strip()
            or len(name.strip()) > 64
            or any(ord(ch) < 32 for ch in name)
        ):
            raise ValueError("Enter a student name between 1 and 64 characters.")
        name = name.strip()
    if kind == "add":
        if c["status"] == "Unconfirmed":
            raise ValueError(
                "Confirm this group in the monthly roster before adding students."
            )
        if not isinstance(person, str) or not re.fullmatch(r"FC-[0-9a-f-]{36}", person):
            raise ValueError("Open Add student again for a new Bank ID.")
        if member and member["name"] == name:
            return {"person": person}
        if db.execute("SELECT 1 FROM people WHERE id=?", (person,)).fetchone():
            raise ValueError("This Bank ID already exists.")
        db.execute("INSERT INTO people(id) VALUES(?)", (person,))
        new_pet(db, person, 1, starter=True)
        pos = db.execute(
            "SELECT COALESCE(MAX(position),0)+1 FROM members WHERE class_id=?", (cid,)
        ).fetchone()[0]
        db.execute("INSERT INTO members VALUES(?,?,?,1,?)", (cid, person, name, pos))
        db.execute("INSERT INTO local_edits VALUES(?,?,?,1)", (cid, person, name))
    else:
        if member is None:
            raise ValueError("This student is no longer in this class.")
        if kind == "rename":
            db.execute(
                "UPDATE members SET name=? WHERE class_id=? AND person=?",
                (name, cid, person),
            )
            db.execute(
                """INSERT INTO local_edits(class_id,person,name) VALUES(?,?,?)
                          ON CONFLICT(class_id,person) DO UPDATE SET name=excluded.name""",
                (cid, person, name),
            )
        elif kind in ("withdraw", "restore"):
            active = int(kind == "restore")
            db.execute(
                "UPDATE members SET active=? WHERE class_id=? AND person=?",
                (active, cid, person),
            )
            db.execute(
                """INSERT INTO local_edits(class_id,person,active) VALUES(?,?,?)
                          ON CONFLICT(class_id,person) DO UPDATE SET active=excluded.active""",
                (cid, person, active),
            )
        else:
            raise ValueError("Unknown roster change.")
    return {"person": person}


def export_period(db, cid):
    period = classroom(db, cid)["period"]
    source = db.execute(
        "SELECT csv FROM roster_sources WHERE period=?", (period,)
    ).fetchone()
    blanks, notes, group_notes = {}, {}, {}
    headers = HEADERS
    if source:
        reader = roster_reader(source[0])
        headers = reader.fieldnames
        for r in reader:
            key = (r["Class"], r[headers[2]])
            if r["Status"] in ("Class", "Unconfirmed"):
                group_notes[key] = r["Evidence"]
            elif r["Student name"]:
                notes[(*key, r["Bank ID"])] = r["Evidence"]
            elif r["Bank ID"]:
                blanks.setdefault(key, []).append(r["Bank ID"])
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(headers)
    for c in db.execute(
        "SELECT * FROM classes WHERE period=? AND visible=1 ORDER BY position,id",
        (period,),
    ):
        key = (c["title"], c["days"])
        group = [period, *key, c["time"]]
        writer.writerow(group + ["", "", c["status"], group_notes.get(key, "")])
        seen = set()
        for r in roster(db, c["id"])["students"]:
            seen.add(r["person"])
            writer.writerow(
                group
                + [
                    r["name"],
                    r["person"],
                    "Active" if r["active"] else "Withdrawn",
                    notes.get((*key, r["person"]), ""),
                ]
            )
        for spare in blanks.get(key, []):
            if spare not in seen:
                writer.writerow(group + ["", spare, "", ""])
    return {"period": period, "csv": out.getvalue()}
