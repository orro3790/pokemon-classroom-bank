"""One-time, verified migration to D1. Local and remote data are never synchronized implicitly."""
import argparse
import hashlib
import json
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path

CLOUD = Path(__file__).resolve().parent
sys.path.insert(0, str(CLOUD.parent))
from accounts import stores
from bank import connect

TABLES = ("people","classes","members","pets","board_tabs","local_edits","settings","receipts","roster_sources")


def wrangler(name, remote, *args):
    exe = shutil.which("wrangler.cmd") or shutil.which("wrangler")
    command = [exe] if exe else [shutil.which("npx.cmd") or "npx","--yes","wrangler@4.170.0"]
    result = subprocess.run(command+["d1","execute",name,"--config",str(CLOUD/"wrangler.toml"),
                            "--remote" if remote else "--local","--json","--yes",*args],
                            capture_output=True, encoding="utf8",errors="replace")
    if result.returncode:
        # SQL and query output can contain private records. Do not print either.
        raise RuntimeError(f"D1 operation failed on {name} (exit {result.returncode}). Check the local Wrangler log.")
    return [] if "--file" in args else json.loads(result.stdout)


def query(name,remote,sql):
    return wrangler(name,remote,"--command",sql)[0]["results"]


def rows_digest(rows):
    items=sorted(json.dumps(dict(row),ensure_ascii=False,sort_keys=True,separators=(",",":")) for row in rows)
    return hashlib.sha256(json.dumps(items,ensure_ascii=False).encode()).hexdigest()


def sql_value(v):
    if v is None: return "NULL"
    if isinstance(v,int): return str(v)
    # Hex UTF-8 also preserves newlines and avoids SQL delimiter ambiguity in input CSVs.
    return "CAST(X'"+v.encode("utf8").hex()+"' AS TEXT)"


def migrate(name,source,remote,folder):
    if not source.is_file(): raise ValueError(f"Missing local database for {name}.")
    with closing(sqlite3.connect(source.resolve().as_uri()+"?mode=ro",uri=True)) as original, closing(connect(":memory:")) as snap:
        original.backup(snap)
        if snap.execute("PRAGMA integrity_check").fetchone()[0]!="ok" or snap.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError(f"The {name} source database did not pass its integrity check.")
        all_rows={t:list(snap.execute("SELECT * FROM "+t)) for t in TABLES}
        sums={t:rows_digest(rows) for t,rows in all_rows.items()}
        fingerprint=rows_digest([sums])
        markers=query(name,remote,"SELECT name FROM sqlite_master WHERE type='table' AND name='bank_revision'")
        if markers:
            saved=query(name,remote,"SELECT revision,source_digest FROM bank_revision WHERE id=1")
            if not saved or saved[0]["source_digest"]!=fingerprint:
                raise ValueError(f"{name} already contains a different migration. Existing progress was preserved.")
            if saved[0]["revision"]>0:
                print(name,"already migrated and in use");return
        else:
            found=query(name,remote,"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('people','classes','pets')")
            if found: raise ValueError(f"{name} contains an unmarked bank. No data was replaced.")
            sql=["PRAGMA defer_foreign_keys=TRUE;"]
            for t in TABLES:
                sql.append(snap.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?",(t,)).fetchone()[0]+";")
            for t,records in all_rows.items():
                for row in records:
                    sql.append("INSERT INTO "+t+" VALUES("+",".join(map(sql_value,row))+");")
            sql+=["CREATE TABLE bank_revision(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0),source_digest TEXT NOT NULL);",
                  f"INSERT INTO bank_revision VALUES(1,0,'{fingerprint}');"]
            path=folder/(name+".sql")
            path.write_text("\n".join(sql),encoding="utf8")
            wrangler(name,remote,"--file",str(path))
        results=wrangler(name,remote,"--command","; ".join("SELECT * FROM "+t for t in TABLES))
        if len(results)!=len(TABLES): raise RuntimeError("D1 returned an incomplete verification.")
        for t,block in zip(TABLES,results):
            if rows_digest(block["results"])!=sums[t]:
                raise RuntimeError(f"{name}: the {t} verification failed.")
        print(name,"verified all",len(TABLES),"tables;",len(all_rows["people"]),"people;",len(all_rows["pets"]),"team slots.")


def setup(args):
    auth="pokemon-bank-auth"
    root=args.credentials.resolve()
    # Refuse to write hosted passwords anywhere in the source checkout or public assets.
    if root.is_relative_to(CLOUD.parent): raise ValueError("Choose a private credentials folder outside the checkout.")
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bank-d1-") as tmp:
        folder=Path(tmp)
        for who,path in stores(args.db.resolve()).items():
            migrate("pokemon-bank-"+who.lower(),path,args.remote,folder)
        wrangler(auth,args.remote,"--file",str(CLOUD/"auth.sql"))
        existing={r["name"] for r in query(auth,args.remote,"SELECT name FROM teachers")}
        for who in ("Matt","Steve"):
            if who in existing: continue
            key=root/(who.lower()+"-first-login.txt")
            if not key.exists():
                with key.open("x",encoding="utf8") as f:
                    f.write(secrets.token_urlsafe(20)+"\n")
                os.chmod(key,0o600)
            password=key.read_text(encoding="utf8").strip()
            salt=secrets.token_bytes(16)
            digest=hashlib.pbkdf2_hmac("sha256",password.encode(),salt,100000)
            path=folder/"credential.sql"
            path.write_text(f"INSERT INTO teachers(name,salt,digest) VALUES('{who}','{salt.hex()}','{digest.hex()}');",encoding="utf8")
            wrangler(auth,args.remote,"--file",str(path))
        assert {r["name"] for r in query(auth,args.remote,"SELECT name FROM teachers")}=={"Matt","Steve"}
        print("Matt and Steve are provisioned. Private first-login files:",root)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--remote",action="store_true")
    parser.add_argument("--db",required=True,type=Path,help="Matt's SQLite file. Steve's sibling file is resolved automatically.")
    parser.add_argument("--credentials",required=True,type=Path)
    setup(parser.parse_args())
