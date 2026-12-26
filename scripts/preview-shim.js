// preview-shim-v1 (26 Dec 2026): runs in the hosted preview page before the game scripts. It answers the routes
// app/main.js answers on a local install: the lobby's /api/local/* requests (drill tweaks, bot picks, default
// smokes, enemy ranks, AIM RUSH bots, drill rename), the offline account / ranking / polls replies, the
// Community Workshop cards, and the game's scene requests (with the same drill changes as main.js: default
// smokes, bot picks, enemy rank, shuffle, round tweaks). Map files that are not in the preview folder come
// from the map host when one is set; /sw.js keeps maps in the browser cache.
// scripts/build-preview.mjs wraps this file in an IIFE that defines CONFIG and __mods (the app modules).
"use strict";

const realFetch = window.fetch.bind(window);
const ORIGIN = location.origin;
const MAP_PREFIX = "/aim-maps/";
const SCENE_PREFIX = "/prod-api/api/v1/public/val/aimlab/scenes/";
const PW_ITEMS = "/prod-api/api/v1/public/val/aimlab/pw/items";
const PW_LOOKUP = "/prod-api/api/v1/val/aimlab/pw/items/lookup";
const WORKSHOP_LIST = "/prod-api/api/v1/public/val/aimlab/workshop";
const STORE = "ov-preview-v1:";
const drills = __mods["drill-shuffle"];
const tweaksMod = __mods["drill-tweaks"];
const enemyRank = __mods["enemy-rank"];
const aimRushRoom = __mods["aim-rush-room"];
const botPicks = __mods["bot-picks"];
const defaultSmokes = __mods["default-smokes"];
const community = __mods["community-feed"];

// ---------- browser storage (the local install keeps these files in <userData>/*.json) ----------
const read = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(STORE + key)); return value == null ? fallback : value; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(STORE + key, JSON.stringify(value)); } catch {} };
const state = {
  tweaks: read("drill-tweaks", {}), bots: read("bot-picks", {}), smokes: read("default-smokes", {}),
  rush: read("aim-rush-room", {}), ranks: read("enemy-ranks", {}), names: read("drill-names", {}),
};
const save = {
  tweaks: () => write("drill-tweaks", state.tweaks), bots: () => write("bot-picks", state.bots), smokes: () => write("default-smokes", state.smokes),
  rush: () => write("aim-rush-room", state.rush), ranks: () => write("enemy-ranks", state.ranks), names: () => write("drill-names", state.names),
};

const reply = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", ...headers } });
const blank = (status) => new Response(null, { status });

// ---------- static data next to the preview ----------
// The workshop list is the static file next to this script; names changed here (drill rename) are applied on top.
let workshopPromise = null;
function workshop() {
  return (workshopPromise ??= realFetch(WORKSHOP_LIST).then((r) => (r.ok ? r.json() : null)).then((j) => (j && Array.isArray(j.data) ? j : { data: [] })).catch(() => ({ data: [] })))
    .then((j) => ({ ...j, data: j.data.map((item) => (item && state.names[item.shareCode] ? { ...item, name: state.names[item.shareCode] } : item)) }));
}
function items() { return workshop().then((j) => j.data); }
const sceneCache = new Map();
function baseScene(code) {
  if (!sceneCache.has(code)) {
    sceneCache.set(code, realFetch(SCENE_PREFIX + encodeURIComponent(code)).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.data) || null).catch(() => null));
  }
  return sceneCache.get(code);
}
async function itemOf(code) { return (await items()).find((item) => item && item.shareCode === code) || null; }

let cardsPromise = null;
function communityCards() {
  return (cardsPromise ??= realFetch("/preview/data/community-cards.json").then((r) => (r.ok ? r.json() : [])).catch(() => []));
}

// ---------- scenes: the same changes app/main.js makes before the game gets a scene ----------
async function sceneReply(code) {
  const base = await baseScene(code);
  if (!base) return null;
  const packaged = CONFIG.packaged[code];
  let scene = base;
  if (packaged) {
    if (aimRushRoom.isCard(code)) scene = aimRushRoom.apply(scene, state.rush[code]);
    scene = botPicks.apply(scene, state.bots[code]);
    scene = defaultSmokes.apply(scene, defaultSmokes.clean(state.smokes));
    if (state.names[code]) scene = { ...scene, name: state.names[code] };
  }
  let data = drills.shuffleScene(scene, Math.random, code);
  data = packaged
    ? enemyRank.sceneWithRank(data, state.ranks[code], enemyRank.isHoldSite(scene, packaged.type), false)
    : enemyRank.sceneWithRank(data, state.ranks[code]);
  data = tweaksMod.apply(data, state.tweaks[code]);
  return reply({ code: "00000", data, msg: "", local: true });
}

// ---------- local helper routes: same answers as the matching block in app/main.js ----------
function bridge(handle, requested, url, req, ctx) {
  const out = { status: 200, body: "" };
  const res = { writeHead(status) { out.status = status; return res; }, end(body) { if (body !== undefined) out.body = String(body); return res; } };
  if (!handle(requested, url, req, res, ctx)) return null;
  return new Response(out.status === 200 ? out.body : null, { status: out.status, headers: out.status === 200 ? { "Content-Type": "application/json" } : {} });
}

async function localApi(requested, url, req) {
  const local = req.headers["x-aim-local"] === "1";
  const set = url.searchParams.get("set"), code = url.searchParams.get("code") || "";
  if (requested.startsWith("/api/local/ranking")) {
    return reply({ success: true, mapId: url.searchParams.get("mapId") || "", mode: url.searchParams.get("mode") || "desc", window: "ALL", since: 0, ranking: [] });
  }
  if (requested === "/api/local/account") return reply({ success: true, user: null, scoreSync: null });
  if (requested === "/api/local/drill-tweaks") {
    if (!tweaksMod.okCode(code)) return blank(400);
    if (set !== null) {
      if (!local) return blank(400);
      let t;
      try { t = tweaksMod.clean(JSON.parse(set)); } catch { return blank(400); }
      if (Object.keys(t).length) state.tweaks[code] = t; else delete state.tweaks[code];
      save.tweaks();
    }
    return reply({ tweaks: tweaksMod.clean(state.tweaks[code]), lengths: tweaksMod.LENGTHS, tracking: !!CONFIG.tracking[code] });
  }
  if (requested === "/api/local/aim-rush-room") {
    if (!aimRushRoom.isCard(code)) return blank(404);
    if (set !== null) {
      if (!local) return blank(400);
      let picks;
      try { picks = JSON.parse(set); } catch { return blank(400); }
      state.rush[code] = aimRushRoom.clean(picks);
      save.rush();
    }
    return reply({ picks: aimRushRoom.clean(state.rush[code]), max: aimRushRoom.MAX });
  }
  if (requested === "/api/local/drill-rename") {
    const name = (url.searchParams.get("name") || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!local || !/^[a-f0-9]{16}$/.test(code) || !name) return blank(400);
    const item = await itemOf(code);
    if (!item || !CONFIG.packaged[code]) return reply({ error: "This drill can't be renamed here." });
    const all = await items();
    const taken = all.some((i) => i && i.shareCode !== code && String(state.names[i.shareCode] || i.name || "").toLowerCase() === name.toLowerCase());
    if (taken) return reply({ error: "Another drill already has that name." });
    if (name === item.name) delete state.names[code]; else state.names[code] = name;
    save.names();
    return reply({ name });
  }
  if (requested === "/api/local/enemy-rank") {
    if (set !== null) {
      if (!local || !enemyRank.isRank(set) || !/^[a-z0-9-]{1,64}$/i.test(code)) return blank(400);
      const scene = await baseScene(code);
      const made = scene ? enemyRank.info(scene).made : null;
      if (made && set === made) delete state.ranks[code]; else state.ranks[code] = set;
      save.ranks();
      return reply({ [code]: scene ? enemyRank.info(scene, state.ranks[code]) : { eligible: true, rank: set } });
    }
    const out = {};
    for (const c of (url.searchParams.get("codes") || "").split(",").slice(0, 200)) {
      if (!/^[a-z0-9-]{1,64}$/i.test(c)) continue;
      const scene = await baseScene(c);
      out[c] = scene ? enemyRank.info(scene, state.ranks[c]) : { eligible: false };
      if (scene && scene.aimShuffle && CONFIG.packaged[c]) out[c].isNew = true;
      if (CONFIG.packaged[c]) out[c].renamable = true;
      if (scene && out[c].eligible) out[c].healFrom = enemyRank.healFrom(scene, ((await itemOf(c)) || {}).type);
    }
    const ranks = enemyRank.RANKS.map(([id, name, rules, color]) => ({ id, name, color, reaction: rules ? rules.reaction : null, heads: rules ? rules.heads : false }));
    return reply({ canRename: true, ranks, cards: out });
  }
  if (requested === "/api/local/drill-plan") {
    if (!/^[a-z0-9-]{1,64}$/i.test(code)) return blank(404);
    const res = await realFetch("/preview/data/plans/" + encodeURIComponent(code) + ".json");
    if (!res.ok) return blank(404);
    return new Response(await res.text(), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (requested === "/api/local/drill-3d") return blank(404); // community cards only; none of them are local here
  if (requested === "/api/local/bot-picks") {
    if (!/^[a-f0-9]{16}$/i.test(code)) return blank(400);
    const scene = await baseScene(code), item = await itemOf(code);
    const ctx = { trainingSet: { scenes: scene ? { [code]: scene } : {}, items: item ? [item] : [] }, mine: [], picks: state.bots, save: save.bots, sendJson: (_req, res, value) => res.writeHead(200).end(JSON.stringify(value)) };
    return bridge(botPicks.handle, requested, url, req, ctx);
  }
  if (requested === "/api/local/default-smokes") {
    const ctx = { state: state.smokes, save: save.smokes, sendJson: (_req, res, value) => res.writeHead(200).end(JSON.stringify(value)) };
    return bridge(defaultSmokes.handle, requested, url, req, ctx);
  }
  return null;
}

async function prodApi(requested, url, method, body) {
  if (requested === "/prod-api/api/v1/public/val/aimlab/polls") return reply({ code: "00000", data: { running: [], ended: [] }, msg: "", local: true });
  if (requested === WORKSHOP_LIST && method === "GET") return reply(await workshop());
  if (requested === PW_ITEMS || requested === PW_ITEMS + "/home" || requested.startsWith(PW_ITEMS + "/")) {
    const cards = await communityCards();
    if (requested === PW_ITEMS + "/home") return reply(community.home(cards));
    if (requested === PW_ITEMS) return reply(community.page(cards, url.searchParams));
    if (requested.startsWith(PW_ITEMS + "/batch/")) {
      const codes = new Set(requested.slice((PW_ITEMS + "/batch/").length).split(","));
      return reply(community.OK(cards.filter((card) => codes.has(card.code))));
    }
    return reply(community.OK(cards.find((card) => card.code === requested.slice(PW_ITEMS.length + 1)) || null));
  }
  if (requested === PW_LOOKUP && method === "POST") {
    let data = body;
    try { if (typeof data === "string") data = JSON.parse(data); } catch { data = null; }
    const list = Array.isArray(data) ? data : Array.isArray(data && data.codes) ? data.codes : [];
    const codes = new Set(list.filter((code) => typeof code === "string").slice(0, 500));
    return reply(community.OK((await communityCards()).filter((card) => codes.has(card.code))));
  }
  return null;
}

async function coverReply() {
  // The preview has no workshop cover images; every card shows the training range picture (main.js uses it too).
  const res = await realFetch("/local/training-range-thumb.png");
  return res.ok ? res : blank(404);
}

// ---------- fetch / XHR interception ----------
function mapFileOf(pathname) { return pathname.startsWith(MAP_PREFIX) ? pathname.slice(MAP_PREFIX.length) : null; }
function mapHostUrl(file) { return String(CONFIG.mapBase).replace(/\/+$/, "") + "/" + encodeURIComponent(file); }

window.fetch = async function (input, init) {
  let url, method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
  try { url = new URL(typeof input === "string" ? input : input && input.url ? input.url : String(input), location.href); } catch { return realFetch(input, init); }
  if (url.origin !== ORIGIN) return realFetch(input, init);
  // Map files that are not in the preview folder come from the map host (R2); /sw.js caches them.
  if (method === "GET" && url.pathname.startsWith(MAP_PREFIX)) {
    const file = mapFileOf(url.pathname), mapId = file.split(".")[0];
    if (CONFIG.mapBase && !CONFIG.maps.includes(mapId)) return realFetch(mapHostUrl(file), init);
    return realFetch(input, init);
  }
  let headers = null, requested = "";
  try { headers = new Headers((init && init.headers) || (input && input.headers) || undefined); requested = decodeURIComponent(url.pathname); } catch { return realFetch(input, init); }
  const req = { method, headers: { "x-aim-local": (headers && headers.get("x-aim-local")) || "" } };
  try {
    if (requested.startsWith(SCENE_PREFIX)) {
      const res = await sceneReply(requested.slice(SCENE_PREFIX.length));
      return res || blank(404);
    }
    if (requested.startsWith("/api/local/")) {
      const res = await localApi(requested, url, req);
      if (res) return res;
      if (method !== "GET") return blank(404); // main.js: other local POST routes are dev-only or missing
      return realFetch(input, init);
    }
    if (requested.startsWith("/prod-api/api/v1/public/val/aimlab/pw/covers/")) return coverReply();
    const body = method === "POST" && init ? init.body : null;
    const res = await prodApi(requested, url, method, body);
    if (res) return res;
  } catch (err) {
    console.warn("preview:", requested, err && err.message);
  }
  return realFetch(input, init);
};

// The game bundle uses XMLHttpRequest (axios) for some files; send its map requests to the map host too.
const xhrOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method, url) {
  const args = Array.prototype.slice.call(arguments);
  try {
    const target = new URL(String(url), location.href);
    if (target.origin === ORIGIN && String(method).toUpperCase() === "GET" && CONFIG.mapBase && target.pathname.startsWith(MAP_PREFIX)) {
      const file = mapFileOf(target.pathname);
      if (!CONFIG.maps.includes(file.split(".")[0])) args[1] = mapHostUrl(file);
    }
  } catch {}
  return xhrOpen.apply(this, args);
};

// Maps load from the browser cache after the first visit (/sw.js); the preview works at the root of its host.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
