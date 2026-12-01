# Contributing to ChopLib

Thank you for helping. You can add a dish, add a photo, fix a name or check a record.

## Add a dish

1. Create `data/foods/<slug>.yaml`. The slug is the dish name in lowercase with dashes,
   e.g. `pounded-yam.yaml`.
2. Fill in at least `name` and `category`. Everything else helps:

```yaml
name: Waakye
category: rice                 # one of data/categories.yaml
aliases:                       # other names people search for
  - name: Wakye
eaten_in: [GH]                 # country codes where it's commonly eaten; leave out if worldwide
description: Rice and beans cooked together with dried sorghum leaves.
main_ingredients: [rice, black-eyed beans, sorghum leaves]
served_with: [shito]           # slugs of other ChopLib dishes
tags: [breakfast]
images: []
verified: false
```

3. Open a pull request. The checks will tell you exactly what to fix if anything is wrong.

Keep text plain: no HTML, no links, no emojis needed. Describe where a dish is **eaten**, not
where it "comes from"; we're not here to settle the jollof debate.

## Add a photo

**The most important rule: only send images you have the right to give away.**

Accepted:

- A photo you took yourself (best of all).
- An illustration you drew yourself.
- An image already marked **CC0** or **public domain**, e.g. on Wikimedia Commons, with its
  page linked in `source_url`.
- An AI-generated image, marked `kind: ai-generated`, and only if it truly looks like the dish.

Not accepted, even though they're "free": Unsplash, Pexels, Pixabay, Google Images, Instagram,
restaurant websites. Their terms don't let us redistribute them in a library like this.

Steps:

1. Put the file in `data/images/<slug>/`, named like `waakye-1.jpg` (lowercase, dashes).
   JPEG, PNG or WebP, at least 400px on the shortest side, under 10 MB.
2. Add it to the dish's file:

```yaml
images:
  - file: waakye-1.jpg
    license: CC0-1.0
    kind: photo                # photo, illustration or ai-generated
    credit: Ama K.
    alt: Waakye with shito, gari and a boiled egg
```

The build removes all hidden data from photos (including GPS location), so it's safe to send
straight from your phone.

By contributing you agree to release your work under CC0 (see `DATA_LICENSE.md`).

## Check a record

Records start as `verified: false`. If you know a dish well, check its name, other names,
description and photo, then open a pull request setting `verified: true` and say in the
description what you checked.

## For maintainers: accepting a photo

Photos sent through the site's form arrive as issues titled "Photo: ...". To accept one:

1. Open the issue and look at the image. Check that it shows the dish, that the licence and
   kind are honest, and that it is not taken from a stock site or a restaurant.
2. Add the `accept-photo` label.

That is all. Within a few minutes the image is in the catalogue, the issue is closed with a
thank-you, and the site and API show it. If something is wrong with the submission, the issue
gets a comment saying what to fix and the label is removed.

To turn a photo down, close the issue as "not planned" with a short reason. Closing an issue
without the label adds nothing.

## Working on the code

```bash
python -m venv .venv && . .venv/bin/activate
pip install --require-hashes --no-deps -r tools/requirements.txt
python tools/validate.py
python tools/build.py
PYTHONPATH=packages/python/src pytest -q tests packages/python/tests
node --test packages/js/test.mjs
```

Please read `SECURITY.md` before changing anything in `tools/`.
