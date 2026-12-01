// ChopLib site. No dependencies, no build step.
//
// Every record is text written by contributors, so nothing here ever sets innerHTML:
// all data reaches the page through textContent or attribute setters.
(() => {
  "use strict";

  const REPO_FALLBACK = "https://github.com/TalvaneHQ/choplib";
  const BRANCH = "main";
  const PAGE_SIZE = 60;
  const DRINKS = new Set(["drink", "soft-drink", "hot-drink", "cocktail", "beer", "wine", "spirit"]);
  // Every ISO 3166-1 alpha-2 code. Must match COUNTRY_CODES in tools/validate.py.
  const COUNTRY_CODES = (
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ " +
    "BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM " +
    "DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS " +
    "GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN " +
    "KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ " +
    "MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM " +
    "PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV " +
    "SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI " +
    "VN VU WF WS YE YT ZA ZM ZW"
  ).split(" ");

  const db = { foods: [], bySlug: new Map(), cats: new Map(), repo: REPO_FALLBACK, ready: false };
  const SVG_NS = "http://www.w3.org/2000/svg";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  // ---------- small DOM helpers ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  function icon(id, size = 18) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", "#" + id);
    svg.append(use);
    return svg;
  }
  // A plate is what a record shows until someone gives it a photo.
  function plate(food, cls = "") {
    const src = food && thumbOf(food);
    const box = h("span", { class: "plate " + cls });
    if (src) box.append(h("img", { src, alt: "", loading: "lazy", decoding: "async", width: 44, height: 44 }));
    else box.append(icon("i-plate", 44));
    return box;
  }
  let toastTimer;
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-on"), 2200);
  }

  // ---------- data ----------
  // Must match normalise_for_search in tools/common.py and the packages.
  const normalise = (text) =>
    String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/[^0-9a-z]+/g, " ").trim().split(/\s+/).filter(Boolean).join(" ");

  function score(query, words, term, isName) {
    const bonus = isName ? 5 : 0;
    if (term === query) return 100 + bonus;
    if (term.startsWith(query)) return 80 + bonus;
    const termWords = term.split(" ");
    if (words.every((qw) => termWords.some((tw) => tw.startsWith(qw)))) return 60 + bonus;
    if (term.includes(query)) return 30 + bonus;
    return 0;
  }
  function search(query, pool = db.foods) {
    const q = normalise(query);
    if (!q) return [];
    const words = q.split(" ");
    const hits = [];
    for (const food of pool) {
      let best = 0, at = 0;
      food._search.forEach((term, i) => {
        const s = score(q, words, term, i === 0);
        if (s > best) { best = s; at = i; }
      });
      if (best) hits.push({ food, score: best, at });
    }
    hits.sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name));
    return hits;
  }

  let regionNames = null;
  try { regionNames = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { /* older browser: show codes */ }
  const countryName = (code) => {
    try { return (regionNames && regionNames.of(code)) || code; } catch (e) { return code; }
  };
  const whereText = (food) =>
    food.eaten_in && food.eaten_in.length ? food.eaten_in.map(countryName).join(", ") : "Worldwide";
  const catName = (slug) => db.cats.get(slug) || slug;
  const catShort = (slug) => catName(slug).replace(/\s*\(.*\)\s*$/, "");

  // Image URLs in the API are absolute. Map them back to this site's own images/ folder so the
  // page never loads a picture from anywhere else.
  function localImage(url) {
    const m = /\/(images\/[a-z0-9-]+\/[a-z0-9-]+\.webp)$/.exec(String(url || ""));
    return m ? m[1] : null;
  }
  const thumbOf = (food) => (food.images && food.images[0] ? localImage(food.images[0].urls && food.images[0].urls.thumb) : null);

  async function load() {
    const get = async (path) => {
      const res = await fetch(path, { credentials: "omit" });
      if (!res.ok) throw new Error(path + " " + res.status);
      return res.json();
    };
    const [foods, cats, meta] = await Promise.all([
      get("api/v1/foods.json"), get("api/v1/categories.json"), get("api/v1/meta.json"),
    ]);
    db.foods = foods
      .map((f) => ({ ...f, _search: [f.name, ...(f.aliases || []).map((a) => a.name)].map(normalise) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    db.bySlug = new Map(db.foods.map((f) => [f.slug, f]));
    db.cats = new Map(cats.map((c) => [c.slug, c.name]));
    if (typeof meta.homepage === "string" && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(meta.homepage)) {
      db.repo = meta.homepage;
    }
    db.ready = true;
  }

  // ---------- shell: nav, theme, mobile drawer ----------
  function buildNav() {
    const counts = new Map();
    for (const f of db.foods) counts.set(f.category, (counts.get(f.category) || 0) + 1);
    $("#count-all").textContent = db.foods.length;
    for (const [slug] of db.cats) {
      if (!counts.get(slug)) continue;
      const item = h("li", null,
        h("a", { class: "nav__item", href: "#/c/" + slug, "data-nav": "/c/" + slug, title: catName(slug) },
          h("span", { text: catShort(slug) }), h("span", { class: "nav__count", text: counts.get(slug) })));
      $(DRINKS.has(slug) ? "#nav-drinks" : "#nav-food").append(item);
    }
    for (const id of ["#repo-link", "#foot-repo"]) $(id).href = db.repo;

    const dishList = $("#dish-list");
    for (const f of db.foods) dishList.append(h("option", { value: f.name }));
    const countryList = $("#country-list");
    for (const name of COUNTRY_CODES.map(countryName).sort((a, b) => a.localeCompare(b))) {
      countryList.append(h("option", { value: name }));
    }
    const select = $("#d-category");
    for (const [slug] of db.cats) select.append(h("option", { value: slug, text: catName(slug) }));

    const noPhoto = db.foods.filter((f) => !(f.images && f.images.length)).length;
    const unchecked = db.foods.filter((f) => !f.verified).length;
    $("#need-photo-count").textContent = noPhoto ? `${noPhoto} of ${db.foods.length} records still have none.` : "";
    $("#need-check-count").textContent = unchecked ? `${unchecked} are waiting.` : "";
  }
  function markNav(path) {
    for (const a of $$("[data-nav]")) {
      if (a.dataset.nav === path) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  }

  function initTheme() {
    const root = document.documentElement;
    const btn = $("#theme-btn");
    const isDark = () => root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const paint = () => {
      $("#theme-icon").setAttribute("href", isDark() ? "#i-sun" : "#i-moon");
      btn.setAttribute("aria-label", isDark() ? "Switch to light theme" : "Switch to dark theme");
    };
    btn.addEventListener("click", () => {
      const next = isDark() ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem("choplib-theme", next); } catch (e) { /* not saved; still applies now */ }
      paint();
    });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint);
    paint();
  }

  let closeDrawer = () => {};
  function initDrawer() {
    const side = $("#side"), btn = $("#menu-btn"), scrim = $("#scrim");
    closeDrawer = () => { if (side.classList.contains("is-open")) set(false); };
    const set = (open) => {
      side.classList.toggle("is-open", open);
      scrim.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      btn.firstElementChild.firstElementChild.setAttribute("href", open ? "#i-close" : "#i-menu");
    };
    btn.addEventListener("click", () => set(!side.classList.contains("is-open")));
    scrim.addEventListener("click", () => set(false));
    side.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && side.classList.contains("is-open")) { set(false); btn.focus(); }
    });
  }

  // ---------- router ----------
  function parseRoute() {
    const raw = location.hash.replace(/^#/, "") || "/";
    const cut = raw.indexOf("?");
    let path = cut < 0 ? raw : raw.slice(0, cut);
    try { path = decodeURIComponent(path); } catch (e) { path = "/"; }
    path = path.replace(/\/+$/, "") || "/";
    return { path, query: new URLSearchParams(cut < 0 ? "" : raw.slice(cut + 1)) };
  }
  let firstRoute = true;
  function route() {
    const { path, query } = parseRoute();
    const view = $("#view");
    closeDrawer();
    view.replaceChildren();
    for (const s of $$("[data-view]")) s.hidden = true;
    let title = "", nav = path, m;

    if (path === "/" || (m = /^\/c\/([a-z-]+)$/.exec(path))) {
      const cat = m && db.cats.has(m[1]) ? m[1] : null;
      if (m && !cat) { title = notFound(view, "No category called “" + m[1] + "”."); }
      else { title = cat ? catShort(cat) : ""; renderCatalogue(view, cat, query); }
    } else if ((m = /^\/dish\/([a-z0-9-]+)$/.exec(path))) {
      const food = db.bySlug.get(m[1]);
      if (food) { title = food.name; nav = "/c/" + food.category; renderDish(view, food); }
      else title = notFound(view, "No record called “" + m[1] + "” yet.", m[1].replace(/-/g, " "));
    } else {
      let key = path, arg = null;
      if ((m = /^(\/contribute\/(?:photo|check))\/([a-z0-9-]+)$/.exec(path))) { key = m[1]; arg = m[2]; }
      const section = $$("[data-view]").find((s) => s.dataset.view === key);
      if (section) {
        section.hidden = false;
        title = section.dataset.title;
        nav = key;
        enterForm(key, arg, query);
        // Restart the entrance so each page change reads as a change.
        section.style.animation = "none"; void section.offsetWidth; section.style.animation = "";
        const at = query.get("at");
        if (at && /^[a-z-]+$/.test(at)) requestAnimationFrame(() => { const t = document.getElementById(at); if (t) t.scrollIntoView(); });
      } else title = notFound(view, "This page does not exist.");
    }

    document.title = title ? `${title} · ChopLib` : "ChopLib: an open catalogue of dishes and drinks";
    markNav(nav);
    if (!firstRoute && !parseRoute().query.get("at")) {
      window.scrollTo(0, 0);
      $("#main").focus({ preventScroll: true });
    }
    firstRoute = false;
  }
  function notFound(view, message, suggestion) {
    view.append(h("div", { class: "page" },
      h("div", { class: "empty" },
        plate(null),
        h("h1", { text: "Nothing on this plate" }),
        h("p", { text: message }),
        h("div", { class: "form-end" },
          h("a", { class: "btn btn--primary", href: "#/" }, "Browse the catalogue"),
          suggestion && h("a", { class: "btn", href: "#/contribute/dish?name=" + encodeURIComponent(suggestion) }, "Add it")))));
    return "Not found";
  }

  // ---------- catalogue ----------
  function renderCatalogue(view, cat, query) {
    const st = {
      q: query.get("q") || "",
      country: COUNTRY_CODES.includes(query.get("country")) ? query.get("country") : "",
      photo: query.get("need") === "photo",
      unchecked: query.get("need") === "check",
      shown: PAGE_SIZE,
    };
    const pool = cat ? db.foods.filter((f) => f.category === cat) : db.foods;
    const countries = [...new Set(pool.flatMap((f) => f.eaten_in || []))]
      .sort((a, b) => countryName(a).localeCompare(countryName(b)));

    const input = h("input", {
      class: "input", type: "search", id: "filter", autocomplete: "off", spellcheck: "false", enterkeyhint: "search",
      placeholder: cat ? "Filter " + catShort(cat).toLowerCase() : "Try “ama”, “koose” or “mojito”",
      "aria-label": "Filter by name", value: st.q,
    });
    const select = h("select", { class: "input", "aria-label": "Where it is eaten" },
      h("option", { value: "", text: "Eaten anywhere" }),
      countries.map((c) => h("option", { value: c, text: "Eaten in " + countryName(c), selected: c === st.country })));
    const chipPhoto = h("button", { class: "chip", type: "button", "aria-pressed": String(st.photo) }, icon("i-check", 16), "Needs a photo");
    const chipCheck = h("button", { class: "chip", type: "button", "aria-pressed": String(st.unchecked) }, icon("i-check", 16), "Not yet checked");
    const countEl = h("span", { role: "status" });
    const clearBtn = h("button", { type: "button", text: "Clear filters" });
    const list = h("ul", { class: "rows-list" });
    const more = h("div", { class: "more" });

    const total = db.foods.length;
    view.append(h("div", { class: "page" },
      h("div", { class: "cat-head" },
        h("div", null,
          h("h1", { text: cat ? catShort(cat) : "Dishes and drinks" }),
          h("p", { class: "lead", text: cat
            ? `${pool.length} of the ${total} records in ChopLib. ${catName(cat) !== catShort(cat) ? catName(cat).replace(/^.*\((.*)\)$/, (_, x) => x[0].toUpperCase() + x.slice(1) + ".") : ""}`.trim()
            : `${total} records with names, other names and freely reusable images. Use them in any app, or add what is missing.` })),
        h("div", { class: "cat-head__actions" },
          !cat && h("a", { class: "btn", href: "#/docs/quickstart" }, "Use it in your app"),
          h("a", { class: "btn btn--primary", href: "#/contribute/dish" }, icon("i-plus"), "Add a dish"))),
      h("div", { class: "filterbar" }, h("div", { class: "filter-input" }, icon("i-search"), input), select, chipPhoto, chipCheck),
      h("div", { class: "result-line" }, countEl, clearBtn),
      list, more));

    function matches() {
      let rows = st.q.trim() ? search(st.q, pool) : pool.map((food) => ({ food, at: 0 }));
      if (st.country) rows = rows.filter(({ food }) => !(food.eaten_in && food.eaten_in.length) || food.eaten_in.includes(st.country));
      if (st.photo) rows = rows.filter(({ food }) => !(food.images && food.images.length));
      if (st.unchecked) rows = rows.filter(({ food }) => !food.verified);
      return rows;
    }
    function paint() {
      const rows = matches();
      const filtered = !!(st.q.trim() || st.country || st.photo || st.unchecked);
      countEl.textContent = filtered
        ? `${rows.length} of ${pool.length} ${pool.length === 1 ? "record" : "records"}`
        : `${pool.length} ${pool.length === 1 ? "record" : "records"}, A to Z`;
      clearBtn.hidden = !filtered;
      list.replaceChildren(...rows.slice(0, st.shown).map((r) => h("li", null, rowFor(r.food, r.at, st.q, !cat))));
      more.replaceChildren();
      if (rows.length > st.shown) {
        const left = rows.length - st.shown;
        more.append(h("button", { class: "btn", type: "button", onclick: () => { st.shown += PAGE_SIZE; paint(); } },
          `Show ${Math.min(PAGE_SIZE, left)} more`));
      }
      if (!rows.length) {
        const name = st.q.trim();
        list.append(h("li", null, h("div", { class: "empty" },
          plate(null),
          h("h2", { text: name ? `Nothing called “${name}” yet` : "Nothing matches these filters" }),
          h("p", { text: name
            ? "Check the spelling, or try another name for it. If it is truly missing, you can add it in a few minutes."
            : "Remove a filter to see more records." }),
          h("div", { class: "form-end" },
            name && h("a", { class: "btn btn--primary", href: "#/contribute/dish?name=" + encodeURIComponent(name) }, icon("i-plus"), `Add “${name}”`),
            h("button", { class: "btn", type: "button", onclick: reset }, "Clear filters")))));
      }
      const p = new URLSearchParams();
      if (st.q.trim()) p.set("q", st.q.trim());
      if (st.country) p.set("country", st.country);
      if (st.photo) p.set("need", "photo"); else if (st.unchecked) p.set("need", "check");
      const qs = p.toString();
      history.replaceState(null, "", "#" + (cat ? "/c/" + cat : "/") + (qs ? "?" + qs : ""));
    }
    function reset() {
      Object.assign(st, { q: "", country: "", photo: false, unchecked: false, shown: PAGE_SIZE });
      input.value = ""; select.value = "";
      chipPhoto.setAttribute("aria-pressed", "false"); chipCheck.setAttribute("aria-pressed", "false");
      paint(); input.focus();
    }
    input.addEventListener("input", () => { st.q = input.value; st.shown = PAGE_SIZE; paint(); });
    select.addEventListener("change", () => { st.country = select.value; st.shown = PAGE_SIZE; paint(); });
    chipPhoto.addEventListener("click", () => {
      st.photo = !st.photo; if (st.photo) st.unchecked = false;
      chipPhoto.setAttribute("aria-pressed", String(st.photo)); chipCheck.setAttribute("aria-pressed", String(st.unchecked)); paint();
    });
    chipCheck.addEventListener("click", () => {
      st.unchecked = !st.unchecked; if (st.unchecked) st.photo = false;
      chipPhoto.setAttribute("aria-pressed", String(st.photo)); chipCheck.setAttribute("aria-pressed", String(st.unchecked)); paint();
    });
    clearBtn.addEventListener("click", reset);
    paint();
  }

  // Wrap the part of `text` that matches the typed query in <mark>, when it can be found as typed.
  function marked(text, q) {
    const needle = q.trim().toLowerCase();
    const i = needle ? text.toLowerCase().indexOf(needle) : -1;
    if (i < 0) return [text];
    return [text.slice(0, i), h("mark", { text: text.slice(i, i + needle.length) }), text.slice(i + needle.length)];
  }
  function rowFor(food, at, q, showCategory) {
    const aliases = (food.aliases || []).map((a) => a.name);
    if (at > 0) aliases.unshift(...aliases.splice(at - 1, 1)); // the name that matched goes first
    return h("a", { class: "row", href: "#/dish/" + food.slug },
      plate(food),
      h("span", null,
        h("span", { class: "row__name" }, marked(food.name, q)),
        aliases.length ? h("span", { class: "row__alias" }, aliases.flatMap((a, i) => [i ? ", " : "", ...(at > 0 && i === 0 ? marked(a, q) : [a])])) : null),
      h("span", { class: "row__cell", text: showCategory ? catShort(food.category) : (food.main_ingredients || []).slice(0, 3).join(", ") }),
      h("span", { class: "row__cell row__cell--where", text: whereText(food) }),
      h("span", { class: "row__status" }, food.verified ? h("span", { class: "tag tag--ok" }, icon("i-check", 14), "Checked") : null));
  }

  // ---------- dish page ----------
  function renderDish(view, food) {
    const base = new URL(".", location.href.split("#")[0]).href;
    const images = (food.images || []).map((img) => ({ ...img, src: localImage(img.urls && img.urls.medium) })).filter((i) => i.src);
    const hasPhoto = images.length > 0;
    const snippets = {
      URL: `${base}api/v1/foods/${food.slug}.json`,
      Python: `import choplib\n\nfood = choplib.get("${food.slug}")\nfood.name          # ${JSON.stringify(food.name)}`,
      JavaScript: `import { get } from "choplib";\n\nconst food = get("${food.slug}");\nfood.name;         // ${JSON.stringify(food.name)}`,
    };
    const codeEl = h("code", { id: "dish-code", text: snippets.URL });
    const tabs = h("div", { class: "tabs", role: "tablist", "aria-label": "Language" },
      Object.keys(snippets).map((name, i) => h("button", {
        type: "button", role: "tab", "aria-selected": String(i === 0), "aria-controls": "dish-code", tabindex: i === 0 ? "0" : "-1", text: name,
        onclick: (e) => selectTab(e.currentTarget),
        onkeydown: (e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          const all = [...tabs.children], next = all[(all.indexOf(e.currentTarget) + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length];
          selectTab(next); next.focus();
        },
      })));
    function selectTab(btn) {
      for (const b of tabs.children) { b.setAttribute("aria-selected", String(b === btn)); b.tabIndex = b === btn ? 0 : -1; }
      codeEl.textContent = snippets[btn.textContent];
    }
    const clean = { ...food }; delete clean._search;

    const fact = (label, node) => node ? [h("dt", { text: label }), h("dd", null, node)] : [];
    const pills = (items, link) => items && items.length ? h("div", { class: "pills" }, items.map((x) => {
      const other = link && db.bySlug.get(x);
      return other ? h("a", { class: "pill", href: "#/dish/" + x, text: other.name }) : h("span", { class: "pill", text: x });
    })) : null;

    view.append(h("div", { class: "page dish" },
      h("article", null,
        h("nav", { class: "crumbs", "aria-label": "Breadcrumb" },
          h("a", { href: "#/", text: "Catalogue" }), h("span", { "aria-hidden": "true", text: "/" }),
          h("a", { href: "#/c/" + food.category, text: catShort(food.category) })),
        h("div", { class: "dish__head" },
          plate(food, "plate--lg"),
          h("div", null,
            h("h1", { text: food.name }),
            food.aliases && food.aliases.length ? h("p", { class: "dish__alias" }, "Also called ",
              food.aliases.flatMap((a, i) => [i ? ", " : "", a.name, a.language ? h("em", { text: ` (${a.language})` }) : null])) : null)),
        food.description ? h("p", { class: "dish__desc", text: food.description }) : null,
        h("dl", { class: "facts" },
          fact("Category", h("a", { href: "#/c/" + food.category, text: catShort(food.category) })),
          fact("Eaten in", whereText(food)),
          fact("Main ingredients", pills(food.main_ingredients)),
          fact("Served with", pills(food.served_with, true)),
          fact("Tags", pills(food.tags))),

        h("h2", { text: hasPhoto ? "Images" : "Image" }),
        hasPhoto
          ? h("div", { class: "photos" }, images.map((img) => h("figure", null,
              h("img", { src: img.src, alt: img.alt || food.name, loading: "lazy", decoding: "async" }),
              h("figcaption", { text: `${img.kind === "ai-generated" ? "AI-generated" : img.kind[0].toUpperCase() + img.kind.slice(1)} by ${img.credit}. ${img.license === "CC0-1.0" ? "CC0" : "Public domain"}.` }))))
          : h("div", { class: "photo-slot" },
              plate(null),
              h("div", null,
                h("p", null, h("strong", { text: "This plate is empty" }),
                  `No one has given a picture of ${food.name} yet. If you have taken one, every app using ChopLib can show it.`),
                h("a", { class: "btn btn--primary", href: "#/contribute/photo/" + food.slug }, "Add a photo"))),

        h("h2", { text: "Use it in your app" }),
        h("div", { class: "code" },
          h("div", { class: "code__bar" }, tabs, h("button", { class: "code__copy", type: "button", "data-copy": "#dish-code", text: "Copy" })),
          h("pre", { tabindex: "0" }, codeEl)),
        h("details", { class: "raw" },
          h("summary", { text: "The full record as JSON" }),
          h("div", { class: "code" },
            h("div", { class: "code__bar" }, h("span", { text: `api/v1/foods/${food.slug}.json` }),
              h("button", { class: "code__copy", type: "button", "data-copy": "#dish-json", text: "Copy" })),
            h("pre", { tabindex: "0" }, h("code", { id: "dish-json", text: JSON.stringify(clean, null, 2) }))))),

      h("aside", { class: "rail", "aria-label": "About this record" },
        h("div", { class: "rail__box" },
          h("h2", { class: "rail__title", text: hasPhoto && food.verified ? "This record is complete" : "Help finish this record" }),
          h("ul", { class: "todo" },
            h("li", { class: hasPhoto ? "done" : "" }, h("span", { class: "dot" }, hasPhoto ? icon("i-check", 12) : null),
              h("span", null, h("strong", { text: hasPhoto ? "Has an image" : "No image yet" }),
                hasPhoto ? "Better ones are always welcome. " : null, h("a", { href: "#/contribute/photo/" + food.slug, text: hasPhoto ? "Add another" : "Add a photo" }))),
            h("li", { class: food.verified ? "done" : "" }, h("span", { class: "dot" }, food.verified ? icon("i-check", 12) : null),
              h("span", null, h("strong", { text: food.verified ? "Checked by someone who knows it" : "Not yet checked" }),
                food.verified ? "Spotted a mistake? " : "Do you know this dish well? ", h("a", { href: "#/contribute/check/" + food.slug, text: food.verified ? "Report it" : "Check it" }))))),
        h("div", { class: "rail__links" },
          h("a", { href: `${db.repo}/blob/${BRANCH}/data/foods/${food.slug}.yaml`, rel: "noopener" }, "Source file on GitHub", icon("i-out", 16)),
          h("a", { href: `${db.repo}/edit/${BRANCH}/data/foods/${food.slug}.yaml`, rel: "noopener" }, "Edit it yourself", icon("i-out", 16)),
          h("a", { href: `api/v1/foods/${food.slug}.json` }, "Raw JSON", icon("i-out", 16))))));
  }

  // ---------- form helpers ----------
  // Tidy text the way the repo checks expect: NFC, one line, no invisible characters.
  const cleanText = (s) => String(s ?? "").normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, " ").replace(/\s+/g, " ").trim();
  // Mirrors text_problems in tools/common.py, in words a contributor can act on.
  function textProblem(s) {
    if (/[<>]/.test(s)) return "Remove the angle brackets (< and >).";
    if (/\b(javascript|vbscript|data)\s*:/i.test(s)) return "Remove “data:” or “javascript:” from the text.";
    if (/\{\{|\}\}|\{%|%\}|\$\{/.test(s)) return "Remove the curly-brace code, such as {{ or ${.";
    if (/&#?[a-z0-9]+;/i.test(s)) return "Write the character itself instead of a code like &amp;.";
    if (/^[=+\-@]/.test(s)) return "It cannot start with =, +, - or @.";
    return "";
  }
  function setMsg(input, message, node) {
    const field = input.closest(".field");
    const ids = (input.getAttribute("aria-describedby") || "").split(" ");
    const msg = document.getElementById(ids.find((id) => id.endsWith("-msg")) || "");
    if (!msg) return;
    const target = msg.classList.contains("field__msg--count") ? msg.firstElementChild : msg;
    target.replaceChildren(...(message ? [message, node ? " " : "", node || ""] : []));
    if (field) field.classList.toggle("is-bad", !!message);
    if (message) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  }
  const splitList = (value) => [...new Set(String(value).split(",").map(cleanText).filter(Boolean))];

  // A text box with a suggestion list that collects several picks as removable tokens.
  function tokenField({ input, box, resolve, label, max, missing }) {
    const picked = new Map();
    function paint() {
      box.replaceChildren(...[...picked].map(([value, text]) => h("button", {
        class: "token", type: "button", "aria-label": `Remove ${text}`,
        onclick: () => { picked.delete(value); paint(); input.focus(); api.onchange(); },
      }, text, icon("i-close", 16))));
    }
    function tryAdd(strict) {
      const typed = cleanText(input.value);
      if (!typed) { setMsg(input, ""); return; }
      const value = resolve(typed, strict);
      if (!value) { if (strict) setMsg(input, missing(typed)); return; }
      if (picked.size >= max && !picked.has(value)) { setMsg(input, `That is the limit: ${max}.`); return; }
      picked.set(value, label(value));
      input.value = ""; setMsg(input, ""); paint(); api.onchange();
    }
    input.addEventListener("input", () => tryAdd(false));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); tryAdd(true); } });
    input.addEventListener("blur", () => tryAdd(true));
    const api = {
      values: () => [...picked.keys()],
      set: (values) => { picked.clear(); for (const v of values) picked.set(v, label(v)); paint(); },
      onchange: () => {},
    };
    return api;
  }
  const countryByName = new Map();
  function resolveCountry(typed, strict) {
    if (!countryByName.size) for (const c of COUNTRY_CODES) countryByName.set(normalise(countryName(c)), c);
    const key = normalise(typed);
    if (countryByName.has(key)) return countryByName.get(key);
    if (/^[a-z]{2}$/.test(key) && strict && COUNTRY_CODES.includes(key.toUpperCase())) return key.toUpperCase();
    if (!strict) return null;
    const starts = [...countryByName].filter(([name]) => name.startsWith(key));
    return starts.length === 1 ? starts[0][1] : null;
  }
  function resolveDish(typed, strict) {
    const key = normalise(typed);
    if (!key) return null;
    const exact = db.foods.find((f) => f._search.includes(key));
    if (exact) return exact.slug;
    if (!strict) return null;
    const hits = search(typed);
    return hits.length === 1 || (hits[0] && hits[0].score >= 80 && (!hits[1] || hits[1].score < 80)) ? hits[0].food.slug : null;
  }

  // YAML scalars: plain when obviously safe, otherwise JSON-quoted (valid YAML double-quoted).
  const yamlStr = (s) =>
    /^[A-Za-z][A-Za-z0-9 ,.'()/&-]*$/.test(s) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(s) ? s : JSON.stringify(s);
  function toYaml(rec) {
    const out = [`name: ${yamlStr(rec.name)}`, `category: ${rec.category || "# choose one"}`];
    if (rec.aliases.length) {
      out.push("aliases:");
      for (const a of rec.aliases) { out.push(`- name: ${yamlStr(a.name)}`); if (a.language) out.push(`  language: ${yamlStr(a.language)}`); }
    }
    const list = (key, items, fmt = yamlStr) => { if (items.length) { out.push(key + ":"); for (const x of items) out.push("- " + fmt(x)); } };
    list("eaten_in", rec.eaten_in, (x) => x);
    if (rec.description) out.push(`description: ${yamlStr(rec.description)}`);
    list("main_ingredients", rec.main_ingredients);
    list("served_with", rec.served_with, (x) => x);
    list("tags", rec.tags, (x) => x);
    out.push("images: []", "verified: false");
    return out.join("\n") + "\n";
  }

  function handOff(form, panel, link, url) {
    link.href = url;
    window.open(url, "_blank", "noopener");
    form.hidden = true;
    panel.hidden = false;
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function focusFirstBad(form) {
    const bad = $('[aria-invalid="true"]', form);
    if (bad) { bad.focus(); bad.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }
  // A single-dish picker used by the photo and check forms.
  function dishPicker(input, onpick) {
    let slug = null;
    const check = (strict) => {
      const typed = cleanText(input.value);
      const found = typed ? resolveDish(typed, strict) : null;
      if (found) {
        slug = found;
        if (strict) input.value = db.bySlug.get(found).name;
        setMsg(input, "");
      } else {
        slug = null;
        if (strict && typed) setMsg(input, `“${typed}” is not in ChopLib yet.`, h("a", { href: "#/contribute/dish?name=" + encodeURIComponent(typed), text: "Add it first" }));
        else if (!typed && strict) setMsg(input, "");
      }
      if (onpick) onpick(slug);
    };
    input.addEventListener("input", () => check(false));
    input.addEventListener("blur", () => check(true));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); check(true); } });
    return {
      get slug() { return slug; },
      set(value) { slug = db.bySlug.has(value) ? value : null; input.value = slug ? db.bySlug.get(slug).name : ""; setMsg(input, ""); if (onpick) onpick(slug); },
      require() { check(true); if (!slug && !cleanText(input.value)) setMsg(input, "Choose a dish or drink from the list."); return slug; },
    };
  }

  // ---------- add a dish ----------
  const DRAFT_KEY = "choplib-draft-dish";
  let dishForm = null;
  function initDishForm() {
    const form = $("#dish-form");
    const el = (id) => $("#d-" + id);
    const aliasBox = el("aliases");
    const aliasMsg = h("p", { class: "field__msg", id: "d-aliases-msg", "aria-live": "polite" });
    aliasBox.after(aliasMsg);
    const touched = new Set();

    function addAlias(name = "", language = "", focus = false) {
      if (aliasBox.children.length >= 20) return;
      const n = aliasBox.children.length + 1;
      const row = h("div", { class: "alias-row" },
        h("input", { class: "input", type: "text", maxlength: "80", autocomplete: "off", placeholder: "Other name", "aria-label": `Other name ${n}`, value: name }),
        h("input", { class: "input", type: "text", maxlength: "40", autocomplete: "off", placeholder: "Language (optional)", "aria-label": `Language of other name ${n}`, value: language }),
        h("button", { class: "icon-btn", type: "button", "aria-label": `Remove other name ${n}`, onclick: () => { row.remove(); update(); } }, icon("i-close", 18)));
      aliasBox.append(row);
      if (focus) row.firstElementChild.focus();
    }
    $("#d-alias-add").addEventListener("click", () => addAlias("", "", true));

    const countries = tokenField({
      input: el("country"), box: $("#d-country-tokens"), resolve: resolveCountry, label: countryName, max: 30,
      missing: (t) => `No country called “${t}”. Pick one from the list.`,
    });
    const served = tokenField({
      input: el("served"), box: $("#d-served-tokens"), resolve: resolveDish, label: (s) => db.bySlug.get(s).name, max: 10,
      missing: (t) => `“${t}” is not in ChopLib yet. You can only link dishes that are.`,
    });
    countries.onchange = served.onchange = () => update();

    function read() {
      const errors = new Map();
      const name = cleanText(el("name").value);
      const slug = normalise(name).replace(/ /g, "-");
      let nameNode = null;
      if (!name) errors.set("name", "Enter the name people use for it.");
      else if (name.length < 2) errors.set("name", "The name needs at least 2 characters.");
      else if (textProblem(name)) errors.set("name", textProblem(name));
      else if (!slug) errors.set("name", "Write the main name in Latin letters. Other scripts can go under Other names.");
      else if (slug.length > 60) errors.set("name", "That name is too long. Use the short, common name.");
      else {
        const same = db.foods.find((f) => f.slug === slug || f._search.includes(normalise(name)));
        if (same) {
          errors.set("name", `${same.name} is already in ChopLib.`);
          nameNode = h("a", { href: "#/dish/" + same.slug, text: "Open it" });
        }
      }
      const category = el("category").value;
      if (!db.cats.has(category)) errors.set("category", "Choose the category that fits best.");

      const aliases = [];
      let aliasError = "";
      for (const row of aliasBox.children) {
        const [n, l] = $$("input", row).map((i) => cleanText(i.value));
        if (!n) { if (l) aliasError = "Enter the name that goes with each language, or remove the row."; continue; }
        const problem = textProblem(n) || textProblem(l) || (l && l.length < 2 ? "Write the language in full, such as Yoruba." : "");
        if (problem) aliasError = problem;
        if (normalise(n) === normalise(name) && n === name) { aliasError = "An other name cannot be the same as the main name."; continue; }
        if (!aliases.some((a) => a.name === n)) aliases.push(l ? { name: n, language: l } : { name: n });
      }
      if (aliasError) errors.set("aliases", aliasError);

      const description = cleanText(el("description").value);
      if (description.length > 400) errors.set("description", "Shorten it to 400 characters or fewer.");
      else if (textProblem(description)) errors.set("description", textProblem(description));

      const ingredients = splitList(el("ingredients").value);
      const badIng = ingredients.find((x) => x.length < 2 || x.length > 40 || textProblem(x));
      if (ingredients.length > 15) errors.set("ingredients", "List the 15 most important at most.");
      else if (badIng) errors.set("ingredients", textProblem(badIng) || `“${badIng}” should be between 2 and 40 characters.`);

      const tags = [...new Set(splitList(el("tags").value).map((t) => normalise(t).replace(/ /g, "-")).filter(Boolean))];
      if (tags.length > 10) errors.set("tags", "Use 10 tags at most.");
      else if (tags.some((t) => t.length > 30)) errors.set("tags", "Keep each tag under 30 characters.");

      const record = {
        name, category, aliases, eaten_in: countries.values(), description,
        main_ingredients: ingredients, served_with: served.values().filter((s) => s !== slug), tags,
      };
      return { record, slug, errors, nameNode };
    }

    function update(showAll = false) {
      const { record, slug, errors, nameNode } = read();
      const show = (key) => showAll || touched.has(key);
      setMsg(el("name"), show("name") || nameNode ? errors.get("name") || "" : "", nameNode);
      if (!errors.has("name") && record.name) {
        const near = search(record.name).filter((x) => x.score >= 60).slice(0, 3).map((x) => x.food);
        const msg = $("#d-name-msg");
        if (near.length) msg.replaceChildren("Already in ChopLib: ", ...near.flatMap((f, i) => [i ? ", " : "", h("a", { href: "#/dish/" + f.slug, text: f.name })]), ". Make sure yours is not one of these.");
      }
      setMsg(el("category"), show("category") ? errors.get("category") || "" : "");
      aliasMsg.textContent = show("aliases") ? errors.get("aliases") || "" : "";
      aliasMsg.classList.toggle("is-bad", !!aliasMsg.textContent);
      setMsg(el("description"), errors.get("description") || "");
      $("#d-description-count").textContent = `${cleanText(el("description").value).length} / 400`;
      setMsg(el("ingredients"), show("ingredients") ? errors.get("ingredients") || "" : "");
      setMsg(el("tags"), show("tags") ? errors.get("tags") || "" : "");

      $("#pv-name").textContent = record.name || "Your dish";
      $("#pv-meta").textContent = [db.cats.has(record.category) ? catShort(record.category) : "Category",
        record.eaten_in.length ? record.eaten_in.map(countryName).join(", ") : "Worldwide"].join(" · ");
      $("#pv-file").textContent = `data/foods/${slug || "your-dish"}.yaml`;
      $("#pv-yaml").textContent = toYaml({ ...record, name: record.name || "Your dish" });
      saveDraft(record);
      return { record, slug, errors };
    }
    function saveDraft(record) {
      try {
        const empty = !record.name && !record.category && !record.description && !record.aliases.length;
        if (empty) localStorage.removeItem(DRAFT_KEY);
        else localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...record, ingredientsRaw: el("ingredients").value, tagsRaw: el("tags").value }));
      } catch (e) { /* drafts are a convenience only */ }
    }
    function fill(d) {
      el("name").value = d.name || "";
      el("category").value = db.cats.has(d.category) ? d.category : "";
      aliasBox.replaceChildren();
      for (const a of d.aliases || []) addAlias(a.name, a.language || "");
      countries.set((d.eaten_in || []).filter((c) => COUNTRY_CODES.includes(c)));
      served.set((d.served_with || []).filter((s) => db.bySlug.has(s)));
      el("description").value = d.description || "";
      el("ingredients").value = d.ingredientsRaw || (d.main_ingredients || []).join(", ");
      el("tags").value = d.tagsRaw || (d.tags || []).join(", ");
    }

    form.addEventListener("input", () => update());
    form.addEventListener("focusout", (e) => {
      const key = (e.target.id || "").replace(/^d-/, "") || (e.target.closest("#d-aliases") ? "aliases" : "");
      if (key) { touched.add(key); update(); }
    });
    form.addEventListener("reset", () => setTimeout(() => {
      touched.clear(); aliasBox.replaceChildren(); countries.set([]); served.set([]); update(); el("name").focus();
    }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const { record, slug, errors } = update(true);
      if (errors.size) { focusFirstBad(form); if (errors.has("aliases") && errors.size === 1) aliasBox.querySelector("input").focus(); return; }
      const url = `${db.repo}/new/${BRANCH}/data/foods?filename=${encodeURIComponent(slug + ".yaml")}&value=${encodeURIComponent(toYaml(record))}`;
      try { localStorage.removeItem(DRAFT_KEY); } catch (err) { /* nothing to clear */ }
      handOff(form, $("#dish-handoff"), $("#dish-handoff-link"), url);
    });
    $("#dish-again").addEventListener("click", () => { $("#dish-handoff").hidden = true; form.hidden = false; form.reset(); });

    try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); if (d && typeof d === "object") fill(d); } catch (e) { /* ignore a broken draft */ }
    update();
    dishForm = { prefill: (name) => { if (name && !el("name").value) { el("name").value = name; touched.add("name"); update(); } }, form };
  }

  // ---------- add a photo ----------
  let photoPicker = null, checkPicker = null;
  function initPhotoForm() {
    const form = $("#photo-form");
    photoPicker = dishPicker($("#p-dish"));
    const found = () => form.elements.origin.value === "found";
    form.addEventListener("change", () => { $("#p-found").hidden = !found(); });

    function sourceProblem(value) {
      if (!value) return "Paste the link to the page where the image and its licence are shown.";
      if (/\s/.test(value)) return "A link cannot contain spaces.";
      let url;
      try { url = new URL(value); } catch (e) { return "That does not look like a link. It should start with https://"; }
      if (url.protocol !== "https:") return "The link must start with https://";
      if (url.username || url.password) return "Remove the username or password from the link.";
      if (/(^|\.)(unsplash|pexels|pixabay|instagram|pinterest|facebook|google|gstatic)\./i.test(url.hostname)) {
        return "We cannot accept images from that site. Its terms do not allow passing them on in a library.";
      }
      return textProblem(value);
    }
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const slug = photoPicker.require();
      const credit = cleanText($("#p-credit").value);
      const alt = cleanText($("#p-alt").value);
      const source = found() ? $("#p-source").value.trim() : "";
      setMsg($("#p-credit"), !credit ? "Enter the name to credit." : credit.length < 2 ? "The credit needs at least 2 characters." : textProblem(credit));
      setMsg($("#p-alt"), textProblem(alt));
      setMsg($("#p-source"), found() ? sourceProblem(source) : "");
      if ($('[aria-invalid="true"]', form)) { focusFirstBad(form); return; }
      const food = db.bySlug.get(slug);
      const p = new URLSearchParams({
        template: "add-photo.yml", title: `Photo: ${food.name}`, dish: slug,
        kind: form.elements.kind.value, license: found() ? $("#p-license").value : "CC0-1.0", credit,
      });
      if (source) p.set("source_url", source);
      if (alt) p.set("alt", alt);
      handOff(form, $("#photo-handoff"), $("#photo-handoff-link"), `${db.repo}/issues/new?${p}`);
    });
    for (const id of ["#p-credit", "#p-alt", "#p-source"]) $(id).addEventListener("input", (e) => setMsg(e.target, ""));
    $("#photo-again").addEventListener("click", () => {
      $("#photo-handoff").hidden = true; form.hidden = false;
      photoPicker.set(null); $("#p-alt").value = ""; $("#p-source").value = ""; $("#p-dish").focus();
    });
  }

  // ---------- check a record ----------
  function initCheckForm() {
    const form = $("#check-form");
    const box = $("#c-record");
    checkPicker = dishPicker($("#c-dish"), (slug) => {
      const food = slug && db.bySlug.get(slug);
      box.hidden = !food;
      if (!food) return;
      const line = (label, value) => value ? h("p", null, label + ": ", h("span", { text: value })) : null;
      box.replaceChildren(
        h("b", { text: food.name }),
        line("Also called", (food.aliases || []).map((a) => a.name + (a.language ? ` (${a.language})` : "")).join(", ")),
        line("Category", catShort(food.category)),
        line("Eaten in", whereText(food)),
        line("Description", food.description),
        line("Main ingredients", (food.main_ingredients || []).join(", ")),
        h("p", null, h("a", { href: "#/dish/" + food.slug, text: "Open the full record" })));
    });
    const changing = () => form.elements.verdict.value === "change";
    form.addEventListener("change", () => { $("#c-change-field").hidden = !changing(); });
    $("#c-change").addEventListener("input", (e) => setMsg(e.target, ""));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const slug = checkPicker.require();
      const change = $("#c-change").value.normalize("NFC").trim();
      setMsg($("#c-change"), changing() && change.length < 5 ? "Say what should change, so the maintainer can act on it." : "");
      if ($('[aria-invalid="true"]', form)) { focusFirstBad(form); return; }
      const food = db.bySlug.get(slug);
      const p = new URLSearchParams({
        template: "check-record.yml", title: `${changing() ? "Correction" : "Checked"}: ${food.name}`, dish: slug,
        verdict: changing() ? "Something needs changing" : "Everything is right",
      });
      if (changing()) p.set("changes", change);
      const know = cleanText($("#c-know").value);
      if (know) p.set("knowledge", know);
      handOff(form, $("#check-handoff"), $("#check-handoff-link"), `${db.repo}/issues/new?${p}`);
    });
    $("#check-again").addEventListener("click", () => {
      $("#check-handoff").hidden = true; form.hidden = false; checkPicker.set(null); $("#c-change").value = ""; $("#c-dish").focus();
    });
  }

  function enterForm(key, arg, query) {
    if (key === "/contribute/dish") { $("#dish-handoff").hidden = true; dishForm.form.hidden = false; dishForm.prefill(cleanText(query.get("name") || "").slice(0, 80)); }
    if (key === "/contribute/photo") { $("#photo-handoff").hidden = true; $("#photo-form").hidden = false; if (arg) photoPicker.set(arg); }
    if (key === "/contribute/check") { $("#check-handoff").hidden = true; $("#check-form").hidden = false; if (arg) checkPicker.set(arg); }
  }

  // ---------- search palette ----------
  const PAGES = [
    ["Add a dish or drink", "Contribute", "#/contribute/dish"],
    ["Add a photo", "Contribute", "#/contribute/photo"],
    ["Check a record", "Contribute", "#/contribute/check"],
    ["Quickstart", "Developers", "#/docs/quickstart"],
    ["API reference", "Developers", "#/docs/api"],
  ];
  function initPalette() {
    const dialog = $("#palette"), input = $("#palette-input"), list = $("#palette-list");
    let options = [], active = 0;
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || "");
    $("#search-key").textContent = isMac ? "⌘K" : "Ctrl K";

    function open() {
      if (dialog.open) return;
      input.value = ""; paint(); dialog.showModal(); input.focus();
    }
    function go(href) { dialog.close(); location.hash = href; }
    function paint() {
      const q = input.value.trim();
      const kids = []; options = [];
      const add = (href, node) => { node.id = "pal-" + options.length; node.addEventListener("click", () => go(href)); options.push({ href, node }); kids.push(node); };
      const group = (text) => kids.push(h("li", { class: "palette__label", role: "presentation", text }));
      if (q) {
        const hits = search(q).slice(0, 8);
        if (hits.length) group("Dishes and drinks");
        for (const { food, at } of hits) {
          add("#/dish/" + food.slug, h("li", { class: "palette__opt", role: "option" }, plate(food),
            h("span", { class: "palette__main" }, h("b", { text: food.name }),
              h("span", { text: at > 0 ? "Also called " + food.aliases[at - 1].name : catShort(food.category) })),
            h("span", { class: "palette__side", text: whereText(food).split(", ").slice(0, 2).join(", ") })));
        }
        const exact = hits.some((x) => x.score >= 100);
        const pages = PAGES.filter(([title]) => normalise(title).includes(normalise(q)));
        if (pages.length || !exact) group(hits.length ? "More" : "Nothing called that yet");
        if (!exact) add("#/contribute/dish?name=" + encodeURIComponent(q), h("li", { class: "palette__opt", role: "option" },
          h("span", { class: "plate" }, icon("i-plus", 20)), h("span", { class: "palette__main" }, h("b", { text: `Add “${q}” to ChopLib` }), h("span", { text: "It takes a few minutes" }))));
        for (const [title, kind, href] of pages) add(href, pageOpt(title, kind));
      } else {
        group("Go to");
        for (const [title, kind, href] of PAGES) add(href, pageOpt(title, kind));
      }
      list.replaceChildren(...kids);
      setActive(0);
    }
    const pageOpt = (title, kind) => h("li", { class: "palette__opt", role: "option" },
      h("span", { class: "plate" }, icon("i-chev", 20)), h("span", { class: "palette__main" }, h("b", { text: title })), h("span", { class: "palette__side", text: kind }));
    function setActive(i) {
      if (!options.length) { input.removeAttribute("aria-activedescendant"); return; }
      active = (i + options.length) % options.length;
      options.forEach((o, n) => o.node.setAttribute("aria-selected", String(n === active)));
      input.setAttribute("aria-activedescendant", options[active].node.id);
      options[active].node.scrollIntoView({ block: "nearest" });
    }
    input.addEventListener("input", paint);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
      else if (e.key === "Enter" && options[active]) { e.preventDefault(); go(options[active].href); }
    });
    list.addEventListener("mousemove", (e) => {
      const opt = e.target.closest(".palette__opt");
      const i = options.findIndex((o) => o.node === opt);
      if (i >= 0 && i !== active) setActive(i);
    });
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
    $("#palette-close").addEventListener("click", () => dialog.close());
    $("#search-btn").addEventListener("click", open);
    document.addEventListener("keydown", (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); open(); }
      else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); open(); }
    });
  }

  // ---------- quickstart demo and docs ----------
  function initDocs() {
    const base = new URL(".", location.href.split("#")[0]).href;
    $("#api-base").textContent = base;
    $("#qs-fetch").textContent =
      `const res = await fetch("${base}api/v1/search-index.json");\n` +
      "const index = await res.json();          // load once, then keep it\n\n" +
      'const typed = "ama";\n' +
      "const hits = index.filter((food) =>\n" +
      "  food.search.some((term) => term.startsWith(typed))\n" +
      ");\n" +
      '// hits[0] -> { slug: "amala", name: "Amala", thumb: ... }\n' +
      "// `search` holds each name in lowercase without accents.";

    const input = $("#demo-input"), list = $("#demo-list"), out = $("#demo-out");
    let hits = [], active = 0;
    function pick({ food }) {
      out.replaceChildren("Added ", h("strong", { text: food.name }), " to the menu. Your app saves the slug ", h("code", { text: food.slug }), ".");
      input.value = ""; paint();
    }
    function paint() {
      hits = search(input.value).slice(0, 5);
      active = 0;
      list.replaceChildren(...hits.map((hit, i) => h("li", {
        class: "demo__opt", role: "option", id: "demo-" + i, "aria-selected": String(i === 0), onclick: () => pick(hit),
      }, plate(hit.food),
        h("span", null, hit.food.name, hit.at > 0 ? h("small", { text: "also called " + hit.food.aliases[hit.at - 1].name }) : null),
        h("code", { text: hit.food.slug }))));
      input.setAttribute("aria-expanded", String(hits.length > 0));
      if (hits.length) input.setAttribute("aria-activedescendant", "demo-0"); else input.removeAttribute("aria-activedescendant");
    }
    input.addEventListener("input", paint);
    input.addEventListener("keydown", (e) => {
      if (!hits.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
        [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
        input.setAttribute("aria-activedescendant", "demo-" + active);
      } else if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
    });
  }

  function initCopy() {
    document.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-copy]");
      if (!btn) return;
      const source = $(btn.dataset.copy);
      try { await navigator.clipboard.writeText(source.textContent); toast("Copied"); }
      catch (err) { toast("Could not copy. Select the text instead."); }
    });
  }

  // ---------- start ----------
  function showLoading() {
    $("#view").replaceChildren(h("div", { class: "page", "aria-busy": "true" },
      h("h1", { text: "Dishes and drinks" }),
      h("div", { class: "skeleton", "aria-hidden": "true" }, Array.from({ length: 8 }, () => h("i")))));
  }
  function showLoadError() {
    $("#view").replaceChildren(h("div", { class: "page" }, h("div", { class: "empty" },
      plate(null),
      h("h1", { text: "The catalogue did not load" }),
      h("p", { text: "Check your connection and try again. If you opened this page as a file, serve the built dist folder instead." }),
      h("div", { class: "form-end" }, h("button", { class: "btn btn--primary", type: "button", onclick: start }, "Try again")))));
  }
  let wired = false;
  async function start() {
    showLoading();
    try { await load(); } catch (e) { showLoadError(); return; }
    if (!wired) {
      wired = true;
      buildNav(); initDishForm(); initPhotoForm(); initCheckForm(); initPalette(); initDocs(); initCopy();
      window.addEventListener("hashchange", route);
    }
    route();
  }
  initTheme();
  initDrawer();
  start();
})();
