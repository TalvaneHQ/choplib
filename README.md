# ChopLib

**An open catalogue of dishes and drinks, with names and freely reusable images, for any app.**

Building a menu, an ordering app or a stock list? Type "ama" and get Amala with a photo,
instead of typing every dish by hand and hunting for images. ChopLib covers what restaurants and
hotels actually serve: African dishes from across the continent, international dishes, and
drinks from water and juice to cocktails, beer, wine and spirits.

An open source project by **Talvane**. Data: CC0. Code: MIT.

## Use it

**Any app (React, mobile, anything that can fetch JSON)**

```
GET https://talvanehq.github.io/choplib/api/v1/search-index.json   # for autocomplete
GET https://talvanehq.github.io/choplib/api/v1/foods/amala.json    # one dish
GET https://talvanehq.github.io/choplib/api/v1/foods.json          # everything
```

The search index is small, so load it once, cache it and filter as the user types. No API key
needed.

**Python / Django**

```bash
pip install choplib
```

```python
import choplib
choplib.search("ama")                 # [Food(name='Amala', ...)]
choplib.search("koose")               # finds Akara by another name
food = choplib.get("amala")
```

**JavaScript / TypeScript**

```bash
npm install choplib
```

```js
import { search, get } from "choplib";
search("ama");                         // [{ slug: "amala", name: "Amala", ... }]
```

The packages bundle the data and work offline.

## What a dish looks like

```json
{
  "slug": "amala",
  "name": "Amala",
  "category": "swallow",
  "aliases": [{ "name": "Àmàlà", "language": "Yoruba" }, { "name": "Elubo" }],
  "eaten_in": ["NG"],
  "description": "A smooth, dark swallow made from yam flour...",
  "served_with": ["ewedu", "gbegiri", "efo-riro"],
  "images": [{
    "kind": "photo", "license": "CC0-1.0", "credit": "...",
    "urls": { "thumb": "...", "medium": "...", "large": "..." }
  }],
  "verified": false
}
```

When someone adds a dish to their menu, save the `slug` alongside your own copy of the name
and image. The slug lets you pull improvements later, and you can always swap in your own photo.

Every image says whether it's a `photo`, an `illustration` or `ai-generated`, so apps can choose
to show real photos only.

`eaten_in` lists the countries where a dish is commonly eaten. A dish with no `eaten_in`, such
as pizza or cola, is eaten worldwide: the packages keep it in results for any country filter.

## Contribute

Add dishes, photos and other names: see [CONTRIBUTING.md](CONTRIBUTING.md).
Security model and reporting: [SECURITY.md](SECURITY.md). Design: [docs/design.md](docs/design.md).

## Status

v0.1: 521 dishes and drinks, including common drink brands. Nigeria and Ghana are covered most deeply, with a first set from
the rest of Africa, international staples and drinks. All are waiting for photos and for people
who know each one to verify them.

Coming next: photos, a simple web form so non-developers can contribute, and **ShelfLib**, the
sibling catalogue for packaged products and barcodes.
