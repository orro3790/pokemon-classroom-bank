"""Package only classroom assets and the shared Python rules, never a local database."""
import hashlib
import json
import shutil
import sys
from pathlib import Path

CLOUD = Path(__file__).resolve().parent
ROOT = CLOUD.parent
sys.path.insert(0, str(ROOT))
from fetch_sprites import ART, SPRITES_REVISION

BUILD = CLOUD / "build"
worker = BUILD / "worker"
assets = BUILD / "assets"
worker.mkdir(parents=True,exist_ok=True)
assets.mkdir(parents=True,exist_ok=True)
for name in ("bank.py","operations.py","roster.py"):
    shutil.copy2(ROOT/name,worker/name)
for name in ("worker.py","storage.py"):
    shutil.copy2(CLOUD/name,worker/name)
# Workers bundles Python modules; keep the two checked-in catalogs with the code.
catalogs = [json.loads((ROOT/"public"/name).read_text(encoding="utf8")) for name in ("catalog.json","pokedex.json")]
(worker/"bank_catalog.py").write_text("import json\nPILOT_CATALOG = json.loads("+repr(json.dumps(catalogs[0]))+")\nPOKEDEX = {int(k):v for k,v in json.loads("+repr(json.dumps(catalogs[1]))+").items()}\n",encoding="utf8")
approved = {".woff2",".png",".gif",".ico",".json",".webp",".svg",".ogg",".js",".css",".html",".txt"}
files = [p for p in sorted((ROOT/"public").rglob("*")) if p.is_file() and p.suffix in approved]
digest = hashlib.sha256(SPRITES_REVISION.encode())
for p in files:
    digest.update(p.relative_to(ROOT/"public").as_posix().encode())
    digest.update(p.read_bytes())
version = digest.hexdigest()[:16]
# Old immutable versions are not part of a new deployment.
for old in (assets/"v").glob("*"):
    if old.is_dir() and old.parent.resolve()==(assets/"v").resolve() and old.name!=version:
        shutil.rmtree(old)
dest = assets/"v"/version
for p in files:
    if p.name=="index.html": continue
    target = dest/p.relative_to(ROOT/"public")
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(p,target)
sprites = [p for p in ART.glob("*") if p.suffix in (".png",".gif") and p.stem.removesuffix("-shiny").isdigit()]
if len(sprites)!=4098: raise SystemExit("Run python fetch_sprites.py to install the pinned sprite archive.")
(dest/"sprites").mkdir(exist_ok=True)
for p in sprites: shutil.copy2(p,dest/"sprites"/p.name)
html=(ROOT/"public/index.html").read_text(encoding="utf8").replace("__ASSET_BASE__",f"/v/{version}/")
(assets/"index.html").write_text(html,encoding="utf8")
(assets/"_headers").write_text("""/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  Strict-Transport-Security: max-age=31536000
  X-Frame-Options: DENY
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
/
  Cache-Control: no-store
/index.html
  Cache-Control: no-store
/v/*
  Cache-Control: public, max-age=31536000, immutable
""",encoding="utf8")
print("Packaged version",version,"with",len(sprites),"sprites.")
