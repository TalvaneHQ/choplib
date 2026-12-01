"""ChopLib: an open catalogue of dishes and drinks with names and freely reusable images.

    >>> import choplib
    >>> choplib.search("ama")[0].name
    'Amala'
    >>> choplib.get("amala").category
    'swallow'

The data ships inside the package. Nothing here touches the network, reads files outside
the package, or runs code from the data.
"""
from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from functools import lru_cache
from importlib import resources

__all__ = ["Food", "Image", "all_foods", "categories", "get", "search", "meta"]
__version__ = "0.1.0"


@dataclass(frozen=True)
class Image:
    kind: str
    license: str
    credit: str
    urls: dict[str, str]
    alt: str | None = None
    source_url: str | None = None

    @property
    def thumb(self) -> str:
        return self.urls["thumb"]

    @property
    def medium(self) -> str:
        return self.urls["medium"]

    @property
    def large(self) -> str:
        return self.urls["large"]


@dataclass(frozen=True)
class Food:
    slug: str
    name: str
    category: str
    aliases: tuple[str, ...] = ()
    eaten_in: tuple[str, ...] = ()
    description: str = ""
    main_ingredients: tuple[str, ...] = ()
    served_with: tuple[str, ...] = ()
    tags: tuple[str, ...] = ()
    images: tuple[Image, ...] = ()
    verified: bool = False
    _search: tuple[str, ...] = field(default=(), repr=False, compare=False)

    @property
    def image(self) -> Image | None:
        """The main image, or None if the dish has no image yet."""
        return self.images[0] if self.images else None

    def to_dict(self) -> dict:
        out = {
            "slug": self.slug, "name": self.name, "category": self.category,
            "aliases": list(self.aliases), "eaten_in": list(self.eaten_in),
            "description": self.description, "main_ingredients": list(self.main_ingredients),
            "served_with": list(self.served_with), "tags": list(self.tags),
            "images": [
                {k: v for k, v in img.__dict__.items() if v is not None} for img in self.images
            ],
            "verified": self.verified,
        }
        return out


def _normalise(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    no_marks = "".join(c for c in decomposed if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^0-9a-z]+", " ", no_marks.casefold()).split())


@lru_cache(maxsize=1)
def _bundle() -> dict:
    raw = resources.files("choplib").joinpath("data/foods.json").read_text(encoding="utf-8")
    return json.loads(raw)


@lru_cache(maxsize=1)
def _foods() -> dict[str, Food]:
    out = {}
    for rec in _bundle()["foods"]:
        aliases = tuple(a["name"] for a in rec.get("aliases", []))
        out[rec["slug"]] = Food(
            slug=rec["slug"],
            name=rec["name"],
            category=rec["category"],
            aliases=aliases,
            eaten_in=tuple(rec.get("eaten_in", [])),
            description=rec.get("description", ""),
            main_ingredients=tuple(rec.get("main_ingredients", [])),
            served_with=tuple(rec.get("served_with", [])),
            tags=tuple(rec.get("tags", [])),
            images=tuple(Image(**img) for img in rec.get("images", [])),
            verified=rec.get("verified", False),
            _search=tuple(_normalise(n) for n in (rec["name"], *aliases)),
        )
    return out


def all_foods() -> list[Food]:
    """Every dish, sorted by name."""
    return sorted(_foods().values(), key=lambda f: f.name)


def get(slug: str) -> Food | None:
    """One dish by slug, e.g. get("amala"). Returns None if not found."""
    return _foods().get(slug)


def categories() -> dict[str, str]:
    """Category slug to display name."""
    return dict(_bundle()["categories"])


def meta() -> dict:
    return dict(_bundle()["meta"])


def _score(query: str, words: list[str], term: str, is_name: bool) -> int:
    bonus = 5 if is_name else 0
    if term == query:
        return 100 + bonus
    if term.startswith(query):
        return 80 + bonus
    term_words = term.split()
    if all(any(tw.startswith(qw) for tw in term_words) for qw in words):
        return 60 + bonus
    if query in term:
        return 30 + bonus
    return 0


def search(query: str, limit: int = 10, *, category: str | None = None,
           country: str | None = None) -> list[Food]:
    """Find dishes by name or alias, accent- and case-insensitive.

    search("ama")  ->  [Amala, ...]
    search("koose")  ->  [Akara]   (matches an alias)
    """
    q = _normalise(query)
    if not q:
        return []
    words = q.split()
    scored = []
    for food in _foods().values():
        if category and food.category != category:
            continue
        # No eaten_in means the dish is eaten worldwide, so it passes any country filter.
        if country and food.eaten_in and country.upper() not in food.eaten_in:
            continue
        best = max(
            _score(q, words, term, i == 0) for i, term in enumerate(food._search)
        )
        if best:
            scored.append((-best, food.name, food))
    scored.sort(key=lambda t: (t[0], t[1]))
    return [f for _, _, f in scored[: max(0, limit)]]
