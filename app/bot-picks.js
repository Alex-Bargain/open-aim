// bot-picks-v1 (25 Dec 2026): pick which bots appear in a round, on the lobby drill cards
// (bot-picker-ui.js). Each map drill card has a BOTS button that lists its bot spots (the scene's fixed
// spawners, e.g. "A Main 1", "A Site 3"). Spots switched off are removed from the scene when the game asks
// for it, so those bots never spawn. main.js keeps the picks in <userData>/bot-picks.json; at least one bot
// always stays.
"use strict";

const okId = (id) => typeof id === "string" && /^[a-z0-9-]{1,64}$/i.test(id);

// { off: ["spawner-3", ...] }; nothing off = the drill as made.
function clean(pick) {
  const off = [];
  if (pick && typeof pick === "object" && Array.isArray(pick.off)) {
    for (const id of pick.off) if (okId(id) && !off.includes(id) && off.length < 200) off.push(id);
  }
  return off.length ? { off } : {};
}

const parseDoc = (scene) => (typeof scene.doc === "string" ? JSON.parse(scene.doc) : scene.doc);

// The fixed bot spots of a scene: [{ id, name, count }] (a spot with maxAlive > 1 shows how many bots it holds).
// Dispatcher or area spawners (no single spot to pick) are not listed; fewer than 2 spots = no picker.
function bots(scene) {
  try {
    const doc = parseDoc(scene);
    if (!doc || !Array.isArray(doc.spawners)) return [];
    const out = [];
    for (const s of doc.spawners) {
      if (!s || typeof s !== "object" || s.kind !== "fixed" || !okId(s.id) || !s.position) continue;
      out.push({ id: s.id, name: String(s.name || s.id).trim().slice(0, 40) || s.id, count: Math.max(1, s.maxAlive | 0) });
    }
    return out.length >= 2 ? out : [];
  } catch { return []; }
}

// scene without the spots switched off (all of them on, or all off = the scene as it is).
function apply(scene, pick) {
  if (!scene) return scene;
  const off = clean(pick).off;
  if (!off) return scene;
  let doc;
  try { doc = parseDoc(scene); } catch { return scene; }
  if (!doc || !Array.isArray(doc.spawners)) return scene;
  const set = new Set(off);
  const keep = doc.spawners.filter((s) => !(s && set.has(s.id)));
  if (keep.length === doc.spawners.length || keep.length === 0) return scene;
  doc.spawners = keep;
  // A random pick of spots (rules.spawnerPick) only counts spots that are still there.
  const pickRule = doc.rules && doc.rules.spawnerPick;
  if (pickRule && Array.isArray(pickRule.pool)) {
    const ids = new Set(keep.map((s) => s.id));
    pickRule.pool = pickRule.pool.filter((id) => ids.has(id));
    if (typeof pickRule.count === "number") pickRule.count = Math.min(pickRule.count, pickRule.pool.length);
    if (!pickRule.pool.length) delete doc.rules.spawnerPick;
  }
  return { ...scene, doc: typeof scene.doc === "string" ? JSON.stringify(doc) : doc };
}

const API = "/api/local/bot-picks";

// Lobby API (main.js): GET /api/local/bot-picks?code=<16 hex> lists the scene's fixed bot spots and the spots
// switched off; &set=<json> { off: [...] } with the X-Aim-Local: 1 header keeps only the spots of this scene,
// saves the pick in ctx.picks and calls ctx.save(). ctx = { trainingSet, mine, picks, save, sendJson }.
// Returns true when the request was this route.
function handle(requested, url, req, res, ctx) {
  if (requested !== API) return false;
  const code = url.searchParams.get("code") || "", set = url.searchParams.get("set");
  if (!/^[a-f0-9]{16}$/i.test(code)) { res.writeHead(400).end(); return true; }
  const scene = ctx.trainingSet.scenes[code] || ctx.mine.find((e) => e.item.shareCode === code)?.scene || null;
  const item = ctx.trainingSet.items.find((i) => i.shareCode === code);
  if (set !== null) {
    if (req.headers["x-aim-local"] !== "1") { res.writeHead(400).end(); return true; }
    if (!scene) { res.writeHead(404).end(); return true; }
    let pick;
    try { pick = JSON.parse(set); } catch { res.writeHead(400).end(); return true; }
    const ids = new Set(bots(scene).map((b) => b.id));
    const picked = clean(pick);
    if (picked.off) picked.off = picked.off.filter((id) => ids.has(id));
    if (!picked.off || !picked.off.length) delete picked.off;
    if (Object.keys(picked).length) ctx.picks[code] = picked; else delete ctx.picks[code];
    ctx.save();
    ctx.sendJson(req, res, { code, mapId: item?.mapId || null, bots: bots(scene), off: ctx.picks[code]?.off || [] });
    return true;
  }
  ctx.sendJson(req, res, { code, mapId: item?.mapId || null, bots: scene ? bots(scene) : [], off: ctx.picks[code]?.off || [] });
  return true;
}

module.exports = { clean, bots, apply, handle };
