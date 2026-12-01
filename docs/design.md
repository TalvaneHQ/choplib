# ChopLib design (v0)

Date: 2026-12-01. Status: accepted, first version under construction.

## What and why

ChopLib is an open catalogue of dishes and drinks, with names, other names, short facts and
freely reusable images. It aims to hold everything a restaurant or hotel might put on a menu:
African dishes from across the continent, international dishes, and drinks. It started with
Nigeria and Ghana. Developers use it in their own apps (Django,
React, mobile) for menus, ordering and stock lists, so nobody has to type "Amala" and hunt for a
photo again. It is an open source project from Talvane, and Talvane's own products use it too.

A sibling project, ShelfLib, will do the same for packaged products and barcodes. It reuses this
repo's tooling but gets its own design, because its data sources and licences are different.

## Goals

- Typing "ama" in any app shows Amala with an image, instantly.
- Anyone can add a dish or a photo.
- Zero cost to run.
- Using ChopLib must never create a way into a consuming app.

## Non-goals (for now)

- Recipes, nutrition values, prices.
- Accounts, logins, write APIs.
- Settling where a dish "comes from". We record where it is eaten.

## Anti-goals

- Images we have no right to redistribute (Unsplash and Pexels terms forbid compiling their
  photos into a library like this).
- Photoreal AI images passed off as real photos.
- Any feature that would let a contributor run code on a consumer's system.

## Approaches considered

- **A. GitHub repo as the database.** Data as YAML files, contributions via pull requests, CI
  builds a static JSON API and packages. Free, auditable, familiar to developers. Hard for
  non-developers.
- **B. Hosted Django app.** Accounts, upload form, moderation queue. Easiest to contribute to,
  but costs money and needs constant moderation.
- **C. A, plus later a simple web form that opens pull requests for non-developers.**

Chosen: **C**, starting with A.

## How it works

- `data/foods/<slug>.yaml`: one dish per file. The slug comes from the file name.
- `data/images/<slug>/`: original images.
- `tools/validate.py`: strict checks on every pull request (see SECURITY.md).
- `tools/build.py`: produces `dist/api/v1/` (search index, full list, one file per dish,
  categories) and re-encoded images in three sizes.
- `packages/python` and `packages/js`: zero-dependency packages that bundle the data and
  search it offline.

## Decisions made in this version (open to change)

- Data licence: CC0. Image licence: CC0 or public domain only, so apps can use images with no
  credit line. Credit is still recorded and shown as a courtesy.
- Every image says whether it is a photo, an illustration or AI-generated.
- Seed records start with `verified: false` until someone who knows the dish checks them.
- Hosting: GitHub Pages for the static API. Base URL is set in `choplib.toml`.

## Scope (changed 2026-12-01)

The first version covered Nigeria and Ghana only. The scope is now all of Africa, international
dishes and drinks, because the restaurants and hotels using it serve all three and need one
place to look. Consequences:

- `eaten_in` accepts every ISO country code. A record with no `eaten_in` is eaten worldwide,
  and the packages keep it in results for any country filter.
- Drinks have their own categories: local drinks, soft drinks, hot drinks, cocktails, beer,
  wine and spirits.
- Common drink brands (Coca-Cola, Star Lager, Hennessy) are records of their own, tagged
  `brand`, next to the generic drink (Cola, Lager Beer). People search and build menus by
  brand name. A brand record holds the name and a plain description only. Logos and
  packaging artwork are trademarks: images for brand records need extra care.
- International dishes carry a cuisine tag such as `italian` or `chinese` where one clearly
  applies.

## Left for later

- The pull-request web form (approach C).
- Server-side search, only if the catalogue outgrows client-side search.
- Deeper coverage of each region. The scope is already worldwide (see below).
- Packaged food products and barcodes. These belong in ShelfLib.
