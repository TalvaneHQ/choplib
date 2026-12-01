import assert from "node:assert/strict";
import { test } from "node:test";
import { search, get, allFoods, meta } from "./index.js";

test("prefix search finds Amala first", () => assert.equal(search("ama")[0].slug, "amala"));
test("case and accents ignored", () => assert.equal(search("ÀMÀLÀ")[0].slug, "amala"));
test("alias search", () => {
  assert.equal(search("koose")[0].slug, "akara");
  assert.equal(search("sobolo")[0].slug, "zobo");
});
test("multi-word prefix", () => assert.equal(search("pou ya")[0].slug, "pounded-yam"));
test("country filter", () => {
  const r = search("soup", { limit: 50, country: "gh" });
  assert.ok(r.length && r.every((f) => !f.eaten_in?.length || f.eaten_in.includes("GH")));
  assert.ok(r.some((f) => f.eaten_in?.includes("GH")));
});
test("get and missing", () => {
  assert.equal(get("waakye").name, "Waakye");
  assert.equal(get("nope"), null);
});
test("no internal fields leak", () => assert.equal("_search" in search("ama")[0], false));
test("empty query and limits", () => {
  assert.deepEqual(search("  "), []);
  assert.equal(search("a", { limit: 3 }).length, 3);
  assert.deepEqual(search(null), []);
});
test("every bundled dish is returned", () => {
  assert.ok(meta.count > 0);
  assert.equal(allFoods().length, meta.count);
});
test("worldwide dishes pass any country filter", () => {
  assert.equal(get("margherita-pizza").eaten_in, undefined);
  assert.ok(search("pizza", { limit: 50, country: "NG" }).some((f) => f.slug === "margherita-pizza"));
  assert.equal(search("ugali", { country: "NG" }).some((f) => f.slug === "ugali"), false);
});
test("drinks and other regions are searchable", () => {
  assert.equal(search("mojito")[0].category, "cocktail");
  assert.equal(search("lager")[0].category, "beer");
  assert.equal(search("injera")[0].slug, "injera");
  assert.equal(search("pina colada")[0].slug, "pina-colada");
});
