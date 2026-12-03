"""Local classroom bank. All roster and collection writes use SQLite transactions."""

import csv
import hashlib
import io
import json
import re
import secrets
import sqlite3
import uuid
from pathlib import Path

from bank_catalog import PILOT_CATALOG, POKEDEX

ROOT = Path(__file__).resolve().parent
ALL_SPECIES = tuple(POKEDEX)
STARTERS = tuple(n for n, entry in POKEDEX.items() if not entry["parent"])
POINT_REASONS = {
    "good-job": {"label": "Good job", "delta": 1},
    "participation": {"label": "Participation", "delta": 1},
    "speaking-english": {"label": "Speaking English", "delta": 1},
    "not-listening": {"label": "Not listening", "delta": -1},
    "bad-attitude": {"label": "Bad attitude", "delta": -1},
    "too-much-korean": {"label": "Too much Korean", "delta": -1},
}
# Largest whole number the browser can display exactly.
MAX_POINTS = 2**53 - 1

HEADERS = [
    "Period",
    "Class",
    "Meeting days",
    "Teaching time",
    "Student name",
    "Bank ID",
    "Status",
    "Evidence",
]
DEMO_NAMES = [
    "Alba",
    "Bram",
    "Cleo",
    "Dex",
    "Elio",
    "Fern",
    "Gwen",
    "Hugo",
    "Indi",
    "Juno",
    "Kit",
    "Luma",
]
SCHEMA = """
CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, points INTEGER NOT NULL DEFAULT 0, lead INTEGER);
CREATE TABLE IF NOT EXISTS classes(id INTEGER PRIMARY KEY, period TEXT NOT NULL, title TEXT NOT NULL,
    days TEXT NOT NULL, time TEXT NOT NULL, status TEXT NOT NULL, position INTEGER NOT NULL, visible INTEGER NOT NULL DEFAULT 1,
    UNIQUE(period, title, days));
CREATE TABLE IF NOT EXISTS members(class_id INTEGER REFERENCES classes(id), person TEXT REFERENCES people(id),
    name TEXT NOT NULL, active INTEGER NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(class_id, person));
CREATE TABLE IF NOT EXISTS pets(id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 6),
    species_id INTEGER, family INTEGER NOT NULL, stage INTEGER NOT NULL, level INTEGER NOT NULL, shiny INTEGER NOT NULL, UNIQUE(person, slot));
CREATE TABLE IF NOT EXISTS board_tabs(class_id INTEGER PRIMARY KEY REFERENCES classes(id));
CREATE TABLE IF NOT EXISTS roster_sources(period TEXT PRIMARY KEY, csv TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS local_edits(class_id INTEGER REFERENCES classes(id), person TEXT REFERENCES people(id),
    name TEXT, active INTEGER, PRIMARY KEY(class_id,person));
CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, payload TEXT NOT NULL, result TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), first INTEGER NOT NULL, second INTEGER NOT NULL);
INSERT OR IGNORE INTO settings VALUES (1,10,20);
"""


def connect(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def new_pet(db, person, slot, starter=False, *, exclude_species=None):
    pool = STARTERS if starter else ALL_SPECIES
    if exclude_species is not None:
        pool = tuple(n for n in pool if n != exclude_species)
    pet = {
        "id": str(uuid.uuid4()),
        "person": person,
        "slot": slot,
        "family": -1,
        "species_id": secrets.choice(pool),
        "stage": 0,
        "level": 1,
        "shiny": 0 if starter else int(secrets.randbelow(64) == 0),
    }
    db.execute(
        """INSERT INTO pets(id,person,slot,family,stage,level,shiny,species_id)
           VALUES (:id,:person,:slot,:family,:stage,:level,:shiny,:species_id)""",
        pet,
    )
    db.execute("UPDATE people SET lead=COALESCE(lead,?) WHERE id=?", (slot, person))
    return pet


def initialize(path, *, practice=True):
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as db:
        db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        if "species_id" not in {
            r["name"] for r in db.execute("PRAGMA table_info(pets)")
        }:
            db.execute("ALTER TABLE pets ADD COLUMN species_id INTEGER")
        for family, line in enumerate(PILOT_CATALOG):
            for stage, species in enumerate(line["stages"]):
                db.execute(
                    "UPDATE pets SET species_id=? WHERE species_id IS NULL AND family=? AND stage=?",
                    (species["art"], family, stage),
                )
        if db.execute("SELECT 1 FROM pets WHERE species_id IS NULL").fetchone():
            raise ValueError("An existing Pokémon could not be matched to the Pokédex.")
        if 'display_title' not in {r['name'] for r in db.execute('PRAGMA table_info(classes)')}:
            db.execute('ALTER TABLE classes ADD COLUMN display_title TEXT')
        if practice and not db.execute("SELECT 1 FROM classes WHERE period='Demo'").fetchone():
            c = db.execute(
                "INSERT INTO classes(period,title,days,time,status,position) VALUES('Demo','Meadow Club','Sample class','','Class',0)"
            )
            for i, name in enumerate(DEMO_NAMES):
                person = f"demo-{i + 1}"
                db.execute("INSERT INTO people(id) VALUES(?)", (person,))
                new_pet(db, person, 1, starter=True)
                db.execute(
                    "INSERT INTO members VALUES(?,?,?,1,?)",
                    (c.lastrowid, person, name, i),
                )


def board(db):
    available = [
        dict(c)
        for c in db.execute(
            "SELECT * FROM classes WHERE visible=1 ORDER BY period,position,id"
        )
    ]
    for c in available:
        c['title'] = c.pop('display_title') or c['title']
    pins = {r[0] for r in db.execute("SELECT class_id FROM board_tabs")}
    selected = [c for c in available if c["id"] in pins] if pins else available
    classes = [dict(c, students=[]) for c in (selected or available[:1])]
    # Keep the class picker small and send names only for classes shown on the board.
    index = {c["id"]: c for c in classes}
    pets = {}
    for (
        pet
    ) in db.execute("""SELECT p.* FROM pets p WHERE EXISTS (SELECT 1 FROM members m
            JOIN classes c ON m.class_id=c.id WHERE m.person=p.person AND m.active=1 AND c.visible=1) ORDER BY slot"""):
        pets.setdefault(pet["person"], []).append(dict(pet))
    for m in db.execute("""SELECT m.class_id,m.name,p.* FROM members m JOIN people p ON m.person=p.id
                           JOIN classes c ON m.class_id=c.id WHERE m.active=1 AND c.visible=1 ORDER BY m.position"""):
        if m["class_id"] not in index:
            continue
        index[m["class_id"]]["students"].append(dict(m, pets=pets.get(m["id"], [])))
    return {
        "classes": classes,
        "available": available,
        "point_reasons": POINT_REASONS,
        "settings": dict(db.execute("SELECT first,second FROM settings").fetchone()),
    }


def roster_reader(raw):
    if not isinstance(raw, str):
        raise TypeError("Choose a monthly roster CSV.")
    reader = csv.DictReader(io.StringIO(raw.lstrip("\ufeff")))
    headers = reader.fieldnames or []
    legacy = [*HEADERS[:2], "Matt meets", *HEADERS[3:]]
    if headers not in (HEADERS, legacy):
        raise ValueError("Use the eight column headings from the example roster CSV.")
    return reader


def parse_roster(raw):
    reader = roster_reader(raw)
    groups, identities, periods = {}, {}, set()
    for number, row in enumerate(reader, 2):
        if None in row:
            raise ValueError(f"Row {number} has more than eight columns.")
        period, title, days, time, name, person, status, _ = [
            (row[k] or "").strip() for k in reader.fieldnames
        ]
        if not any([period, title, days, time, name, person, status]):
            continue
        if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", period) or not title or not days:
            raise ValueError(
                f"Row {number} needs a YYYY-MM period, class and meeting group."
            )
        periods.add(period)
        key = (period, title, days)
        g = groups.setdefault(
            key, {"time": time, "status": None, "rows": {}, "number": number}
        )
        if status in ("Class", "Unconfirmed"):
            if g["status"] is not None or name or person:
                raise ValueError(
                    f"Row {number} needs one class heading with blank student fields per group."
                )
            g.update(status=status, time=time)
            continue
        if not name and not status:
            continue
        if status not in ("", "Active", "Withdrawn") or not name:
            raise ValueError(
                f"Check the name and status in row {number}. Use Active or Withdrawn."
            )
        if not re.fullmatch(
            r"[A-Za-z0-9_-]{1,64}", person
        ) or person.lower().startswith("demo-"):
            raise ValueError(
                f"Row {number} needs a permanent Bank ID. Use a spare row or add the student in Teacher and download the updated roster."
            )
        if person in g["rows"]:
            raise ValueError(
                f"The Bank ID on row {number} appears twice in this class."
            )
        if (
            person in identities
            and identities[person] != name
            and status != "Withdrawn"
        ):
            raise ValueError(
                f"Row {number} uses the same Bank ID for different names in this period."
            )
        if status != "Withdrawn":
            identities[person] = name
        g["rows"][person] = (name, status != "Withdrawn", number)
    if len(periods) != 1:
        raise ValueError("Import one complete monthly roster at a time.")
    for g in groups.values():
        if g["status"] is None:
            raise ValueError(
                f"Keep the Class heading for the group at row {g['number']}."
            )
        if g["status"] == "Unconfirmed" and any(
            active for _, active, _ in g["rows"].values()
        ):
            raise ValueError(
                f"Confirm the enrollment, then change Unconfirmed to Class in row {g['number']}."
            )
    return periods.pop(), groups


def sync_roster(db, raw, approved=None):
    period, groups = parse_roster(raw)
    before = {
        (r["title"], r["days"], r["person"]): r["name"]
        for r in db.execute(
            """SELECT c.title,c.days,m.person,m.name FROM members m JOIN classes c ON c.id=m.class_id
           WHERE c.period=? AND c.visible=1 AND m.active=1""",
            (period,),
        )
    }
    after = {
        (title, days, p): name
        for (_, title, days), g in groups.items()
        for p, (name, active, _) in g["rows"].items()
        if active
    }
    local = list(
        db.execute(
            """SELECT c.title,c.days,l.person,l.name,l.active,m.name AS current_name
                              FROM local_edits l JOIN classes c ON c.id=l.class_id
                              JOIN members m ON m.class_id=c.id AND m.person=l.person WHERE c.period=?""",
            (period,),
        )
    )
    for edit in local:
        key = edit["title"], edit["days"], edit["person"]
        if (period, *key[:2]) not in groups:
            continue
        active = key in after if edit["active"] is None else bool(edit["active"])
        if active:
            after[key] = edit["name"] or after.get(key) or edit["current_name"]
        else:
            after.pop(key, None)
    token = hashlib.sha256(
        (raw + json.dumps(sorted(before.items()), ensure_ascii=False)).encode()
    ).hexdigest()
    summary = {
        "period": period,
        "classes": len(groups),
        "active": len(after),
        "add": len(after.keys() - before.keys()),
        "hide": len(before.keys() - after.keys()),
        "rename": sum(before[k] != after[k] for k in before.keys() & after.keys()),
        "token": token,
    }
    if approved is None:
        return summary
    if approved != token:
        raise ValueError("This roster changed. Review the import again.")
    db.execute("UPDATE classes SET visible=0 WHERE period=?", (period,))
    db.execute(
        "UPDATE members SET active=0 WHERE class_id IN (SELECT id FROM classes WHERE period=?)",
        (period,),
    )
    for position, ((_, title, days), g) in enumerate(groups.items()):
        cid = db.execute(
            """INSERT INTO classes(period,title,days,time,status,position) VALUES(?,?,?,?,?,?)
            ON CONFLICT(period,title,days) DO UPDATE SET time=excluded.time,status=excluded.status,
            position=excluded.position,visible=1 RETURNING id""",
            (period, title, days, g["time"], g["status"], position),
        ).fetchone()[0]
        for person, (name, active, order) in g["rows"].items():
            added = db.execute(
                "INSERT OR IGNORE INTO people(id) VALUES(?)", (person,)
            ).rowcount
            if added:
                new_pet(db, person, 1, starter=True)
            db.execute(
                """INSERT INTO members VALUES(?,?,?,?,?) ON CONFLICT(class_id,person)
                DO UPDATE SET name=excluded.name,active=excluded.active,position=excluded.position""",
                (cid, person, name, int(active), order),
            )
    for (pr, title, days), g in groups.items():
        cid = db.execute(
            "SELECT id FROM classes WHERE period=? AND title=? AND days=?",
            (pr, title, days),
        ).fetchone()[0]
        edits = list(db.execute("SELECT * FROM local_edits WHERE class_id=?", (cid,)))
        for edit in edits:
            person = edit["person"]
            remote = g["rows"].get(person)
            name, active = edit["name"], edit["active"]
            if remote and remote[0] == name:
                name = None
            remote_active = int(bool(remote and remote[1]))
            if active == remote_active:
                active = None
            if name is not None or active is not None:
                db.execute(
                    "UPDATE members SET name=COALESCE(?,name),active=COALESCE(?,active) WHERE class_id=? AND person=?",
                    (name, active, cid, person),
                )
                db.execute(
                    "UPDATE local_edits SET name=?,active=? WHERE class_id=? AND person=?",
                    (name, active, cid, person),
                )
            else:
                db.execute(
                    "DELETE FROM local_edits WHERE class_id=? AND person=?",
                    (cid, person),
                )
    db.execute("INSERT OR REPLACE INTO roster_sources VALUES(?,?)", (period, raw))
    return summary


def award_points(db, action):
    people = (
        action.get("people") if action["kind"] == "group-point" else [action.get("person")]
    )
    active = {
        row[0]
        for row in db.execute(
            """SELECT m.person FROM members m JOIN classes c ON c.id=m.class_id
               WHERE m.class_id=? AND m.active=1 AND c.visible=1""",
            (action.get("class_id"),),
        )
    }
    whole_class = action["kind"] == "group-point" and action.get("whole_class") is True
    if whole_class:
        people = sorted(active)
    if (
        not isinstance(people, list)
        or not people
        or not all(isinstance(person, str) and person for person in people)
        or len(set(people)) != len(people)
    ):
        raise ValueError("Select one or more students from this class.")
    if not active.issuperset(people):
        raise ValueError("The class roster changed. Check your selection and try again.")
    if whole_class or (action["kind"] == "group-point" and "amount" in action):
        delta = action.get("amount")
        if type(delta) is not int or not 0 < abs(delta) <= MAX_POINTS:
            raise ValueError("Enter a nonzero whole number.")
    else:
        reason = POINT_REASONS.get(action.get("reason", "participation"))
        if reason is None:
            raise ValueError("Choose a classroom point reason.")
        delta = reason["delta"]
    updated = db.executemany(
        """UPDATE people SET points=points+:delta
           WHERE id=:person AND points+:delta BETWEEN -:limit AND :limit""",
        ({"person": person, "delta": delta, "limit": MAX_POINTS} for person in people),
    )
    if updated.rowcount != len(people):
        raise ValueError("That change would put a balance outside the displayable range.")
    return {"awarded": len(people)}


def trade_pokemon(db, action):
    offers = action.get("offers")
    if not isinstance(offers, list) or len(offers) != 2:
        raise ValueError("Choose one Pokémon from each team.")
    pets = []
    for offer in offers:
        if (not isinstance(offer, dict) or not isinstance(offer.get("person"), str)
                or not isinstance(offer.get("pet"), str) or type(offer.get("level")) is not int):
            raise ValueError("Choose one Pokémon from each team.")
        pet = db.execute(
            """SELECT p.* FROM pets p JOIN members m ON m.person=p.person
               JOIN classes c ON c.id=m.class_id WHERE c.id=? AND c.visible=1 AND m.active=1
               AND p.person=? AND p.id=? AND p.level=?""",
            (action.get("class_id"), offer["person"], offer["pet"], offer["level"]),
        ).fetchone()
        if pet is None:
            raise ValueError("A team has changed. Choose the Pokémon again.")
        pets.append(dict(pet))
    left, right = pets
    if left["person"] == right["person"]:
        raise ValueError("Choose two different students to trade.")
    # Vacate both occupied slots before inserting the same individuals into their new teams.
    db.execute("DELETE FROM pets WHERE id IN (?,?)", (left["id"], right["id"]))
    left["person"], right["person"] = right["person"], left["person"]
    left["slot"], right["slot"] = right["slot"], left["slot"]
    db.executemany(
        """INSERT INTO pets(id,person,slot,species_id,family,stage,level,shiny)
           VALUES(:id,:person,:slot,:species_id,:family,:stage,:level,:shiny)""",
        pets,
    )


def change(db, action):
    key = action.get("request")
    if not isinstance(key, str) or not re.fullmatch(r"[a-fA-F0-9-]{36}", key):
        raise ValueError("Refresh the board to try this action again.")
    kind, person = action.get("kind"), action.get("person")
    # One receipt follows the original catch and its optional replacement.
    original = {**action, "kind": "catch"} if kind == "reroll" else action
    payload = json.dumps(original, sort_keys=True)
    saved = db.execute(
        "SELECT payload,result FROM receipts WHERE id=?", (key,)
    ).fetchone()
    result = {}
    if saved:
        if saved["payload"] != payload:
            raise ValueError("This request was already used.")
        result = json.loads(saved["result"])
        pet = result.get("pet")
        if pet and "species_id" not in pet:
            pet["species_id"] = PILOT_CATALOG[pet["family"]]["stages"][pet["stage"]][
                "art"
            ]
        if kind != "reroll" or result.get("rerolled"):
            return result
    elif kind == "reroll":
        raise ValueError("Open the original catch to use its re-roll.")
    if kind in ("point", "group-point"):
        result = award_points(db, action)
    elif kind == "trade":
        trade_pokemon(db, action)
    elif not db.execute(
        """SELECT 1 FROM members m JOIN classes c ON c.id=m.class_id WHERE m.class_id=?
                         AND person=? AND active=1 AND visible=1""",
        (action.get("class_id"), person),
    ).fetchone():
        raise ValueError("This student is no longer on this board.")
    elif kind == "adjust-points":
        amount = action.get("amount")
        if type(amount) is not int or not 0 < abs(amount) <= MAX_POINTS:
            raise ValueError("Enter a nonzero whole number, such as 40 or -5.")
        row = db.execute(
            """UPDATE people SET points=points+:amount
               WHERE id=:person AND abs(points+:amount)<=:limit RETURNING points""",
            {"person": person, "amount": amount, "limit": MAX_POINTS},
        ).fetchone()
        if row is None:
            raise ValueError("That balance is too large to display exactly.")
        result = {"points": row["points"]}
    elif kind in ("catch", "reroll"):
        slot = action.get("slot")
        if type(slot) is not int or not 1 <= slot <= 6:
            raise ValueError("Choose a slot between 1 and 6.")
        current = db.execute(
            "SELECT id,level,species_id FROM pets WHERE person=? AND slot=?",
            (person, slot),
        ).fetchone()
        if kind == "reroll":
            if (
                not current
                or current["id"] != result["pet"]["id"]
                or current["level"] != 1
            ):
                raise ValueError(
                    "This catch has changed. Reopen the team to see its Pokémon."
                )
            db.execute("DELETE FROM pets WHERE id=?", (current["id"],))
            result["pet"] = new_pet(
                db, person, slot, exclude_species=current["species_id"]
            )
            result["rerolled"] = True
            db.execute(
                "UPDATE receipts SET result=? WHERE id=?", (json.dumps(result), key)
            )
            return result
        if current:
            raise ValueError("This slot already has a creature. Choose an empty one.")
        result["pet"] = new_pet(db, person, slot)
    else:
        pet = db.execute(
            "SELECT * FROM pets WHERE id=? AND person=?", (action.get("pet"), person)
        ).fetchone()
        if not pet:
            raise ValueError("This creature has left the team. Open the student again.")
        if kind == "level":
            first, second = db.execute("SELECT first,second FROM settings").fetchone()
            level = pet["level"] + 1
            stage, species_id = pet["stage"], pet["species_id"]
            choices = POKEDEX[species_id]["next"]
            threshold = first if stage == 0 else second
            result["evolved"] = bool(choices and level >= threshold)
            if result["evolved"]:
                species_id = secrets.choice(choices)
                stage += 1
            db.execute(
                "UPDATE pets SET level=?,stage=?,species_id=? WHERE id=?",
                (level, stage, species_id, pet["id"]),
            )
        elif kind == "lead":
            db.execute("UPDATE people SET lead=? WHERE id=?", (pet["slot"], person))
        elif kind == "release":
            db.execute("DELETE FROM pets WHERE id=?", (pet["id"],))
            db.execute(
                "UPDATE people SET lead=(SELECT MIN(slot) FROM pets WHERE person=?) WHERE id=? AND lead=?",
                (person, person, pet["slot"]),
            )
        else:
            raise ValueError("Unknown teacher action.")
    db.execute("INSERT INTO receipts VALUES(?,?,?)", (key, payload, json.dumps(result)))
    return result
