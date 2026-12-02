"""Import one local school class from a name column or a one-name-per-line text file."""

import argparse
import csv
import json
import getpass
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPCookieProcessor

from roster import roster_column


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, required=True)
    parser.add_argument("--list-columns", action="store_true", help="show the CSV/TSV column names and exit")
    parser.add_argument("--name-column", help="exact CSV/TSV header containing the display name")
    parser.add_argument("--encoding", default="utf-8-sig", help="file encoding, e.g. utf-8-sig or cp949")
    parser.add_argument("--class-name", help="class to create or add to")
    parser.add_argument("--period", help="filing month, YYYY-MM (default: this month)")
    parser.add_argument("--port", type=int, default=8765, help="local board port")
    parser.add_argument("--teacher", choices=["Joy", "Matt", "Steve"], default="Matt")
    args = parser.parse_args()

    try:
        raw = args.file.read_text(encoding=args.encoding)
        if args.file.suffix.lower() == ".txt":
            names = raw.splitlines()
        elif args.file.suffix.lower() in (".csv", ".tsv"):
            columns = roster_column(raw)["columns"]
            if args.list_columns:
                for column in columns:
                    print(column)
                return
            if not args.name_column or columns.count(args.name_column) != 1:
                parser.error("Use --list-columns, then choose one unique header with --name-column.")
            names = roster_column(raw, columns.index(args.name_column))["names"]
        else:
            parser.error("Use a UTF-8 CSV, TSV or TXT file. Export an Excel sheet as CSV first.")
        if not args.class_name:
            parser.error("Supply --class-name for the class to import.")
        data = {"title": args.class_name, "period": args.period, "names": names}
        request = Request(
            f"http://127.0.0.1:{args.port}/api/roster/class",
            data=json.dumps(data).encode(),
            headers={"Content-Type": "application/json"},
        )
        client = build_opener(HTTPCookieProcessor(CookieJar()))
        base = f"http://127.0.0.1:{args.port}/api/"
        headers = {"Content-Type": "application/json"}
        credentials = {"username": args.teacher, "password": getpass.getpass("Local bank password: ")}
        client.open(Request(base + "login", json.dumps(credentials).encode(), headers), timeout=30).close()
        try:
            with client.open(request, timeout=30) as response:
                result = json.load(response)
        finally:
            client.open(Request(base + "logout", b"{}", headers), timeout=30).close()

    except HTTPError as error:
        raise SystemExit(json.load(error).get("error", str(error))) from error
    except URLError as error:
        raise SystemExit("Start the local bank first and check --port.") from error
    except (OSError, ValueError, LookupError, csv.Error) as error:
        raise SystemExit(str(error)) from error
    print(f"Class saved: {result['added']} added, {result['existing']} already listed.")


if __name__ == "__main__":
    main()
