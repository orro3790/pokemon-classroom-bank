"""Read the pinned National Dex used by the classroom bank."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PILOT_CATALOG = json.loads((ROOT / "public/catalog.json").read_text(encoding="utf-8"))
POKEDEX = {
    int(k): v
    for k, v in json.loads(
        (ROOT / "public/pokedex.json").read_text(encoding="utf-8")
    ).items()
}
