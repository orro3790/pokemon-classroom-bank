"""Teacher-authorized bank operations shared by local SQLite and Workers."""

from bank import change, sync_roster
from roster import classroom, edit_member, export_period, import_class, roster, roster_column


def update_bank(path, db, data):
    if path == "/api/action":
        result = change(db, data)
    elif path == "/api/roster/column":
        result = roster_column(data.get("csv"), data.get("column"))
    elif path == "/api/roster/class":
        result = import_class(db, data)
    elif path == "/api/roster/preview":
        result = sync_roster(db, data.get("csv"))
    elif path == "/api/roster/apply":
        if not data.get("token"):
            raise ValueError("Preview the complete roster first.")
        result = sync_roster(db, data.get("csv"), data["token"])
    elif path == "/api/class/name":
        selected = classroom(db, data.get("class_id"))
        cid = selected["id"]
        title = data.get("title")
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 64:
            raise ValueError("Enter a class name up to 64 characters.")
        if selected["days"] == "School class":
            if db.execute("SELECT 1 FROM classes WHERE id!=? AND period=? AND days=? AND title=? COLLATE NOCASE",
                          (cid, selected["period"], selected["days"], title.strip())).fetchone():
                raise ValueError("A class with that name already exists this month.")
            db.execute("UPDATE classes SET title=?,display_title=NULL WHERE id=?", (title.strip(), cid))
        else:
            db.execute("UPDATE classes SET display_title=? WHERE id=?", (title.strip(), cid))
        result = {}
    elif path == "/api/roster/list":
        result = roster(db, data.get("class_id"))
    elif path == "/api/roster/edit":
        result = edit_member(db, data)
    elif path == "/api/roster/export":
        result = export_period(db, data.get("class_id"))
    elif path == "/api/tabs":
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
    elif path == "/api/settings":
        a, b = data.get("first"), data.get("second")
        if not all(type(n) is int for n in (a, b)) or not 2 <= a < b <= 100:
            raise ValueError(
                "Choose two increasing evolution levels between 2 and 100."
            )
        db.execute("UPDATE settings SET first=?,second=?", (a, b))
        result = {"first": a, "second": b}
    else:
        raise ValueError("Unknown operation.")
    return result
