// ChopLib: an open catalogue of dishes and drinks with names and freely reusable images.
// The data ships inside the package. No network calls, no dependencies, no install scripts.
import bundle from "./data/foods.js";

const normalise = (text) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^0-9a-z]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");

const FOODS = Object.freeze(
  bundle.foods.map((f) =>
    Object.freeze({
      ...f,
      _search: [f.name, ...(f.aliases || []).map((a) => a.name)].map(normalise),
    }),
  ),
);
const BY_SLUG = new Map(FOODS.map((f) => [f.slug, f]));

const strip = ({ _search, ...rest }) => rest;

function score(query, words, term, isName) {
  const bonus = isName ? 5 : 0;
  if (term === query) return 100 + bonus;
  if (term.startsWith(query)) return 80 + bonus;
  const termWords = term.split(" ");
  if (words.every((qw) => termWords.some((tw) => tw.startsWith(qw)))) return 60 + bonus;
  if (term.includes(query)) return 30 + bonus;
  return 0;
}

/**
 * Find dishes by name or other name, ignoring case and accents.
 * search("ama") -> [{ slug: "amala", name: "Amala", ... }]
 */
export function search(query, { limit = 10, category, country } = {}) {
  const q = normalise(String(query ?? ""));
  if (!q) return [];
  const words = q.split(" ");
  const cc = country ? String(country).toUpperCase() : null;
  const hits = [];
  for (const food of FOODS) {
    if (category && food.category !== category) continue;
    // No eaten_in means the dish is eaten worldwide, so it passes any country filter.
    if (cc && food.eaten_in?.length && !food.eaten_in.includes(cc)) continue;
    let best = 0;
    food._search.forEach((term, i) => {
      best = Math.max(best, score(q, words, term, i === 0));
    });
    if (best) hits.push([best, food]);
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
  return hits.slice(0, Math.max(0, limit)).map(([, f]) => strip(f));
}

/** One dish by slug, or null. */
export function get(slug) {
  const f = BY_SLUG.get(slug);
  return f ? strip(f) : null;
}

/** Every dish, sorted by name. */
export function allFoods() {
  return [...FOODS].sort((a, b) => a.name.localeCompare(b.name)).map(strip);
}

export const categories = Object.freeze({ ...bundle.categories });
export const meta = Object.freeze({ ...bundle.meta });
