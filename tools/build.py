"""Build the static API, images and package data from data/.

Usage: python tools/build.py [repo_root]

Output:
  dist/api/v1/meta.json           version, counts, licence
  dist/api/v1/categories.json
  dist/api/v1/search-index.json   small: what an autocomplete needs
  dist/api/v1/foods.json          every record in full
  dist/api/v1/foods/<slug>.json   one record
  dist/images/<slug>/<name>-<size>.webp
  packages/python/src/choplib/data/foods.json
  packages/js/data/foods.json

Every image is decoded and re-encoded from pixels only. Metadata (EXIF, GPS, comments,
embedded profiles) and anything hidden after the image data is dropped, so the files we
publish cannot carry anything except a picture.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import ROOT, load_config, load_yaml, normalise_for_search  # noqa: E402
from validate import validate_repo  # noqa: E402

FIELD_ORDER = [
    "slug", "name", "category", "aliases", "eaten_in", "description",
    "main_ingredients", "served_with", "tags", "images", "verified",
]


def _write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=False),
        encoding="utf-8",
    )


def _process_image(src: Path, out_dir: Path, stem: str, sizes: dict[str, int]) -> dict[str, str]:
    """Re-encode src into WebP at each size. Returns {size_name: file_name}."""
    out_dir.mkdir(parents=True, exist_ok=True)
    produced = {}
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)  # respect camera rotation, then forget EXIF
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            background = Image.new("RGB", im.size, (255, 255, 255))
            background.paste(im, mask=im.split()[-1])
            im = background
        else:
            im = im.convert("RGB")
        # Copy pixels into a brand-new image so no info dict travels with it.
        clean = Image.new("RGB", im.size)
        clean.paste(im)
        for size_name, longest in sizes.items():
            copy = clean.copy()
            copy.thumbnail((longest, longest), Image.Resampling.LANCZOS)
            name = f"{stem}-{size_name}.webp"
            copy.save(out_dir / name, "WEBP", quality=82, method=6)
            produced[size_name] = name
    return produced


def build(root: Path = ROOT) -> int:
    errors, _warnings, records = validate_repo(root)
    if errors:
        for e in errors:
            print(f"ERROR: {e}")
        print("Build stopped: fix validation errors first.")
        return 1

    cfg = load_config(root)
    base = cfg["base_url"].rstrip("/")
    version = cfg["api_version"]
    sizes = cfg["image_sizes"]
    categories = load_yaml(root / "data" / "categories.yaml")

    dist = root / "dist"
    if dist.exists():
        shutil.rmtree(dist)
    api = dist / "api" / version

    full: list[dict] = []
    index: list[dict] = []
    for slug in sorted(records):
        rec = dict(records[slug])
        images_out = []
        for img in rec.get("images", []):
            stem = Path(img["file"]).stem
            files = _process_image(
                root / "data" / "images" / slug / img["file"], dist / "images" / slug, stem, sizes
            )
            entry = {k: img[k] for k in ("kind", "license", "credit", "alt", "source_url") if k in img}
            entry["urls"] = {s: f"{base}/images/{slug}/{f}" for s, f in files.items()}
            images_out.append(entry)
        rec["images"] = images_out
        rec["slug"] = slug
        rec.setdefault("verified", False)
        ordered = {k: rec[k] for k in FIELD_ORDER if k in rec}
        full.append(ordered)
        _write_json(api / "foods" / f"{slug}.json", ordered)

        index.append({
            "slug": slug,
            "name": rec["name"],
            "aliases": [a["name"] for a in rec.get("aliases", [])],
            "category": rec["category"],
            "eaten_in": rec.get("eaten_in", []),
            "search": sorted({
                normalise_for_search(n)
                for n in [rec["name"], *[a["name"] for a in rec.get("aliases", [])]]
            }),
            "thumb": images_out[0]["urls"]["thumb"] if images_out else None,
        })

    epoch = os.environ.get("SOURCE_DATE_EPOCH")
    built = datetime.fromtimestamp(int(epoch), timezone.utc) if epoch else datetime.now(timezone.utc)
    meta = {
        "name": "ChopLib",
        "api_version": version,
        "built_at": built.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(full),
        "data_license": "CC0-1.0",
        "image_license": "CC0-1.0 or public domain",
        "homepage": "https://github.com/TalvaneHQ/choplib",
    }
    _write_json(api / "meta.json", meta)
    _write_json(api / "categories.json", [{"slug": k, "name": v} for k, v in categories.items()])
    _write_json(api / "foods.json", full)
    _write_json(api / "search-index.json", index)

    bundle = {"meta": meta, "categories": categories, "foods": full}
    _write_json(root / "packages" / "python" / "src" / "choplib" / "data" / "foods.json", bundle)
    _write_json(root / "packages" / "js" / "data" / "foods.json", bundle)
    # Plain ES module copy, so React Native, older Node and every bundler can import it
    # without JSON import attributes. json.dumps output is valid JavaScript.
    (root / "packages" / "js" / "data" / "foods.js").write_text(
        "// Generated by tools/build.py. Do not edit.\nexport default "
        + json.dumps(bundle, ensure_ascii=True, separators=(",", ":"))
        + ";\n",
        encoding="utf-8",
    )

    (dist / ".nojekyll").write_text("", encoding="utf-8")
    # The site is static files only; copy it as it is next to the API.
    shutil.copytree(root / "site", dist, dirs_exist_ok=True)
    print(f"Built {len(full)} foods into {dist.relative_to(root)}/ (base URL {base})")
    return 0


if __name__ == "__main__":
    sys.exit(build(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT))
