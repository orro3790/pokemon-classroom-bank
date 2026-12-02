"""Populate the offline National Pokédex from a sparse Git checkout of PokéAPI."""

import argparse
import csv
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
DEFAULT_DATA = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "EiE" / "PokemonBank"
DATA = Path(os.environ.get("POKEMON_BANK_DATA") or DEFAULT_DATA).expanduser().resolve()
ART = DATA / "sprites"
SPRITES_REVISION = "97d1af6e69e0ca7b988526c1722d4e7f63ab5790"
DATA_REVISION = "de6760be38b60a3024f1d9054330ff265f0dc619"
FILE_LIST_SHA256 = "9774e0e4e047a841f5dcccb4df0a87864e137c9546f06362969f0429df158543"
ANIM = "versions/generation-v/black-white/animated"
HABITATS = {
    1: "grove",
    2: "meadow",
    3: "frost",
    4: "grove",
    5: "mesa",
    6: "mesa",
    7: "meadow",
    8: "frost",
    9: "mesa",
    10: "mesa",
    11: "tide",
    12: "meadow",
    13: "meadow",
    14: "frost",
    15: "frost",
    16: "frost",
    17: "grove",
    18: "meadow",
}


def download(url):
    with urlopen(
        Request(url, headers={"User-Agent": "EiE-offline-bank-setup"}), timeout=45
    ) as r:
        return r.read()


def checkout(work):
    repo = work / "sprites"
    subprocess.run(
        [
            "git",
            "clone",
            "--depth",
            "1",
            "--filter=blob:none",
            "--no-checkout",
            "https://github.com/PokeAPI/sprites.git",
            str(repo),
        ],
        check=True,
    )
    patterns = [
        f"/sprites/pokemon/{sub}[0-9]*.{suffix}"
        for sub, suffix in [
            ("", "png"),
            ("shiny/", "png"),
            (ANIM + "/", "gif"),
            (ANIM + "/shiny/", "gif"),
        ]
    ]
    subprocess.run(
        [
            "git",
            "-C",
            str(repo),
            "sparse-checkout",
            "set",
            "--no-cone",
            "/LICENCE.txt",
            *patterns,
        ],
        check=True,
    )
    subprocess.run(
        ["git", "-C", str(repo), "fetch", "--depth=1", "origin", SPRITES_REVISION],
        check=True,
    )
    subprocess.run(["git", "-C", str(repo), "checkout", "--quiet", "--detach", SPRITES_REVISION], check=True)
    rev = DATA_REVISION
    (work / "data-revision.txt").write_text(rev, encoding="ascii")
    for table in (
        "pokemon_species",
        "pokemon_species_names",
        "pokemon_types",
        "pokemon_stats",
        "types",
        "pokemon",
    ):
        (work / (table + ".csv")).write_bytes(
            download(
                f"https://raw.githubusercontent.com/PokeAPI/pokeapi/{rev}/data/v2/csv/{table}.csv"
            )
        )


def rows(work, table):
    with (work / (table + ".csv")).open(encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


def verify_cache():
    try:
        manifest = json.loads((ART / "manifest.json").read_text(encoding="utf-8"))
        hashes = manifest["files"]
        file_list = json.dumps(hashes, sort_keys=True, separators=(",", ":")).encode("ascii")
        if (manifest["sprites_revision"] != SPRITES_REVISION
                or manifest["data_revision"] != DATA_REVISION
                or hashlib.sha256(file_list).hexdigest() != FILE_LIST_SHA256):
            return False
        return (ART / "LICENCE.txt").is_file() and all(
            hashlib.sha256((ART / name).read_bytes()).hexdigest() == expected
            for name, expected in hashes.items()
        )
    except (OSError, KeyError, TypeError, ValueError):
        return False


def species_details(work, default_forms, species):
    names = {r["id"]: r["identifier"].title() for r in rows(work, "types")}
    types, stats = {}, {}
    for r in rows(work, "pokemon_types"):
        types.setdefault(int(r["pokemon_id"]), []).append((int(r["slot"]), names[r["type_id"]]))
    for r in rows(work, "pokemon_stats"):
        stats.setdefault(int(r["pokemon_id"]), {})[r["stat_id"]] = int(r["base_stat"])
    return {
        n: {"types": [name for _, name in sorted(types[form])],
            "attack": stats[form]["2"], "defense": stats[form]["3"],
            "legendary": species[n]["is_legendary"] == "1", "mythical": species[n]["is_mythical"] == "1"}
        for n, form in default_forms.items() if n in species
    }


def build(work):
    repo = work / "sprites"
    upstream = repo / "sprites/pokemon"
    species = {int(r["id"]): r for r in rows(work, "pokemon_species")}
    names = {
        int(r["pokemon_species_id"]): r["name"]
        for r in rows(work, "pokemon_species_names")
        if r["local_language_id"] == "9"
    }
    default_forms = {
        int(r["species_id"]): int(r["id"])
        for r in rows(work, "pokemon")
        if r["is_default"] == "1"
    }
    types = {
        int(r["pokemon_id"]): int(r["type_id"])
        for r in rows(work, "pokemon_types")
        if r["slot"] == "1"
    }
    details = species_details(work, default_forms, species)
    dex = {}
    hashes = {}
    ART.mkdir(parents=True, exist_ok=True)
    for num, r in species.items():
        form = default_forms[num]
        entry = {
            "id": num,
            "name": names[num],
            "habitat": HABITATS[types[form]],
            "parent": int(r["evolves_from_species_id"] or 0),
            "next": [],
            **details[num],
        }
        for shiny in (False, True):
            sub = "shiny/" if shiny else ""
            for animated in (False, True):
                ext = "gif" if animated else "png"
                src = upstream / (ANIM if animated else "") / sub / f"{form}.{ext}"
                if animated:
                    entry["shinyAnimated" if shiny else "animated"] = src.is_file()
                    if not src.is_file():
                        continue
                content = src.read_bytes()
                if not content.startswith(b"GIF8" if animated else b"\x89PNG"):
                    raise ValueError(f"Invalid image for species {num}")
                dest = ART / (str(num) + ("-shiny" if shiny else "") + "." + ext)
                sha = hashlib.sha256(content).hexdigest()
                hashes[dest.name] = sha
                if (
                    not dest.exists()
                    or hashlib.sha256(dest.read_bytes()).hexdigest() != sha
                ):
                    partial = dest.with_suffix(dest.suffix + ".part")
                    partial.write_bytes(content)
                    partial.replace(dest)
        dex[num] = entry
    for num, entry in dex.items():
        if entry["parent"]:
            dex[entry["parent"]]["next"].append(num)
    manifest = {
        "sprites_revision": subprocess.check_output(
            ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
        ).strip(),
        "data_revision": (work / "data-revision.txt").read_text().strip(),
        "files": hashes,
    }
    shutil.copyfile(repo / "LICENCE.txt", ART / "LICENCE.txt")
    for dest, data in [
        (ART / "manifest.json", manifest),
        (ROOT / "public/pokedex.json", dex),
    ]:
        contents = json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
        if dest.is_file() and dest.read_text(encoding="utf-8") == contents:
            continue
        partial = dest.with_suffix(".tmp")
        partial.write_text(contents, encoding="utf-8", newline="\n")
        partial.replace(dest)
    print(f"Cached {len(dex)} species and {len(hashes)} sprite files.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="check the installed sprite files without downloading")
    parser.add_argument(
        "--source", type=Path, help="reuse a prepared PokéAPI checkout and CSVs"
    )
    args = parser.parse_args()
    if args.verify or not args.source:
        if verify_cache():
            print(f"Verified all 4,098 sprite files in {ART}.")
            raise SystemExit(0)
        if args.verify:
            raise SystemExit("Sprite cache incomplete or changed. Run fetch_sprites.py to install or repair it.")
    if args.source:
        build(args.source)
    else:
        with tempfile.TemporaryDirectory() as scratch:
            work = Path(scratch)
            checkout(work)
            build(work)
    if not verify_cache():
        raise SystemExit("The installed sprites do not match this edition.")
