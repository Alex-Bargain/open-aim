// make-map-scenarios-v1 (25 Dec 2026): makes one "Rush" and one "Split" scenario for every site on every map
// (scenarios/<prefix>-<site>-rush.json and -split.json). Bots are the same armed static bots the other map
// drills use; they stand at real spots taken from the map's callout points (app/site/aim-maps/<map>.minimap.json)
// and the standing spots already found in scenarios/ for that map, so every bot is on the floor.
//   node scripts/make-map-scenarios.mjs          write the scenarios
//   node scripts/make-map-scenarios.mjs --check  only tell which ones are missing
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { MAP_SITES } from "./map-sites.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCEN = path.join(ROOT, "scenarios");
const MAPS_DIR = path.join(ROOT, "app", "site", "aim-maps");
const CHECK_ONLY = process.argv.includes("--check");
const STAMP = "2026-12-25 12:00:00";
const DURATION = 60;

const p = (x, z, label) => ({ p: [x, z], label });
const r = (name) => name; // callout name (may end with #index for a repeated name)

// Per map: template scenario (its scene wrapper, environment, blocks), the player start for each site's rush
// and split drill (existing player spawns of that map: [x, y, z, yaw]), and per site the two lanes.
const CONFIG = {
  ascent: {
    template: "ascent-a-main-attack-pre-aim-hard",
    players: { A: { rush: [-31, 4.00000033841821, -44.7, 1.5707963267948966], split: [-22, -27.54, 4.0000001, 1.5707963267948966] }, B: { rush: [-46, 23, 1.0000001, 1.5707963267948966], split: [-22, -27.54, 4.0000001, 1.5707963267948966] } },
    sites: {
      A: { route: [r("A – Main"), r("A – Wine")], alt: [r("A – Tree"), r("A – Window")] },
      B: { route: [r("B – Main"), r("Mid – Small room")], alt: [r("Mid – Market"), r("Mid – Pizza")] },
    },
  },
  duality: {
    template: "bind-a-attack-through-showers-hard",
    players: { A: { rush: [18, 1.02, -64, 0], split: [38, 1.02, -67, 0] }, B: { rush: [-57, 1, -65, 0], split: [-24, 2.2, -64, 1.59] } },
    sites: {
      A: { route: [r("A – Short"), r("A – Lobby")], alt: [r("A – Baths"), r("A – Lamps")] },
      B: { route: [r("B – Long"), r("B – Fountain")], alt: [r("B – Window"), r("B – Hall")] },
    },
  },
  bonsai: {
    template: "split-a-main-attack-pre-aim-hard",
    players: { A: { rush: [-30, 3, -70, 1.57], split: [-30, 4.5, -25, 1.57] }, B: { rush: [-27, 3, 13, 1.57], split: [-30, 4.5, -25, 1.57] } },
    sites: {
      A: { route: [r("A – Main"), r("A – Lobby")], alt: [r("A – Ramp"), r("A – Screens")] },
      B: { route: [r("B – Side path"), r("B – Lobby")], alt: [r("B – Garage"), r("B – Alley")] },
    },
  },
  triad: {
    template: "haven-a-long-attack-pre-aim-hard",
    players: { A: { rush: [-74, 1, -68, 3.7], split: [-45, 3, -30, 1.57] }, B: { rush: [-43, 1, -3, 1.57], split: [-52, 1, 13, 3.14] }, C: { rush: [-52, 1, 13, 3.14], split: [-43, 1, -3, 1.57] } },
    sites: {
      A: { route: [r("A – Long"), r("A – Lobby")], alt: [r("A – Sewer"), r("A – Side path")] },
      B: { route: [r("Mid – Courtyard"), r("Mid – Doors")], alt: [r("A – Garden"), r("C – Window")], pool: [r("B – Back room"), r("B – Site"), r("Mid – Window"), r("A – Garden"), r("C – Window"), r("Mid – Doors")] },
      C: { route: [r("C – Long"), r("C – Lobby")], alt: [r("C – Garage"), r("C – Window")] },
    },
  },
  port: {
    template: "icebox-b-attack-pre-aim",
    players: { A: { rush: [-9, 0.94, 51, 4.66], split: [-13, 1, 39, 4.68] }, B: { rush: [-12, 1, 13, 0], split: [-13, 1, 20, 4.76] } },
    sites: {
      A: { route: [r("Pipes"), r("Belt")], alt: [r("Screen"), r("Nest")], pool: [r("Rafters"), r("Site#0"), r("Pipes"), r("Belt"), r("Screen"), r("Nest")] },
      B: { route: [r("Orange"), r("Blue")], alt: [r("Hall"), r("Back")], pool: [r("Snowman"), r("Kitchen"), r("Hut"), r("Site#1"), r("Tube"), r("Boiler"), r("Pallet"), r("Yellow")] },
    },
  },
  canyon: {
    template: "creator-fracture-drill-a",
    players: { A: { rush: [9, 5.36, -42, 0], split: [7, 4, -131, 4.66] }, B: { rush: [-56, 5.5, -65, 3.63], split: [-40, 3, -44, 0.59] } },
    sites: {
      A: { route: [r("A Main"), r("A Hall")], alt: [r("A Door"), r("A Rope")] },
      B: { route: [r("B Main"), r("B Tunnel")], alt: [r("B Arcade"), r("B Bench")] },
    },
  },
  pitt: {
    template: "creator-pearl-drill-a",
    players: { A: { rush: [52.2, 6.073, -44.1, 6.27], split: [24.2, 10, -15, 0] }, B: { rush: [-34.3, 6.01, -26.3, 0], split: [23.7, 10, -13.6, 0] } },
    sites: {
      A: {
        route: [p(46.6, -58.2, "A Main"), p(49.9, -59.9, "A Main")],
        alt: [p(23.3, -77.2, "A Link"), p(23.5, -72.0, "A Link")],
        pool: [p(48.6, -79.9, "A Site"), p(55.9, -73.1, "A Site"), p(56.1, -64.3, "A Site"), p(53.5, -75.0, "A Site"), p(45.1, -76.3, "A Site"), p(42.5, -80.0, "A Site"), p(38.5, -81.6, "A Site"), p(52.6, -74.8, "A Site")],
      },
      B: {
        route: [p(-50.2, -46.0, "B Main"), p(-56.6, -42.8, "B Main"), p(-60.2, -41.3, "B Main")],
        alt: [p(-28.4, -51.8, "B Link"), p(-27.3, -66.6, "B Link")],
        pool: [p(-55.1, -65.2, "B Site"), p(-51.3, -63.4, "B Site"), p(-43.3, -72.5, "B Site"), p(-55.3, -75.2, "B Site"), p(-55.2, -67.2, "B Site"), p(-39.5, -73.4, "B Site"), p(-36.8, -58.9, "B Site"), p(-38.3, -59.4, "B Site")],
      },
    },
  },
  jam: {
    template: "lotus-a-main-attack-easy",
    players: { A: { rush: [17, 3, -21, 4.71], split: [7, 3, -31, 0] }, B: { rush: [7, 3, -31, 0], split: [-14, 1.5, -24, 0] }, C: { rush: [-14, 1.5, -24, 0], split: [-37, 1, -52, 3.49] } },
    sites: {
      A: { route: [r("A – Main"), r("A – Lobby")], alt: [r("A – Side path"), r("A – Tree")] },
      B: { route: [r("B – Main"), r("B – Pillars")], alt: [r("A – Side path"), r("C – Passage door")], pool: [r("B – Upper level"), r("B – Main"), r("B – Pillars"), r("B – Site"), r("A – Side path"), r("C – Passage door")] },
      C: { route: [r("C – Main"), r("C – Lobby")], alt: [r("C – Side path"), r("C – Bend")] },
    },
  },
  juliett: {
    template: "creator-sunset-a-pre-aim",
    players: { A: { rush: [29, 0, 14, 4.71], split: [24, 0, 14, 0] }, B: { rush: [-31, 4, 20, 0], split: [-11, 2, 13, 4.7] } },
    sites: {
      A: { route: [r("A – Main"), r("A – Lobby")], alt: [r("A – Side path"), r("A – Alley")] },
      B: { route: [r("B – Main"), r("B – Lobby")], alt: [r("B – Market"), r("Mid – Red brick path")] },
    },
  },
  infinity: {
    template: "abyss-a-main-pre-aim-hard",
    players: { A: { rush: [36.5, 8.004, -22.4, 0], split: [35.2, 8.002, -15.5, 0] }, B: { rush: [28.5, 4.0, 32, 1.57], split: [35.2, 8.002, -15.5, 0] } },
    sites: {
      A: {
        route: [p(19.3, -36.1, "A Main"), p(16.1, -30.8, "A Main"), p(21.9, -54.4, "A Main"), p(9.5, -50.2, "A Main")],
        alt: [p(-26, -52, "A Side"), p(-15, -47, "A Side"), p(4, -26, "A Side"), p(0, -34, "A Side")],
        pool: [p(8, -59, "A Site"), p(-8, -45, "A Site"), p(-5, -45, "A Site"), p(-11, -55, "A Site"), p(3, -36, "A Site"), p(5, -41, "A Site"), p(-9, -41, "A Site"), p(3, -52, "A Site"), p(-3, -34, "A Site")],
      },
      B: {
        route: [p(17, 42, "B Main"), p(13, 42, "B Main"), p(19, 51, "B Main"), p(13, 59, "B Main"), p(19, 59, "B Main")],
        alt: [p(0, -6, "B Mid"), p(-3, 4, "B Mid"), p(-19, 9, "B Mid"), p(-25, 0, "B Mid")],
        pool: [p(-11, 51, "B Site"), p(-4, 53, "B Site"), p(0, 53, "B Site"), p(-21, 58, "B Site"), p(-20, 59, "B Site"), p(-5, 39, "B Site"), p(-3, 56, "B Site"), p(-20, 46, "B Site"), p(-12, 36, "B Site"), p(-5, 42, "B Site"), p(-24, 40, "B Site")],
      },
    },
  },
  rook: {
    template: "corrode-a-main-attack-pre-aim-hard",
    players: { A: { rush: [19, 4, -29, 1.57], split: [18, 4.5, -10, 3.14] }, B: { rush: [7, 7, 29, 1.57], split: [27, 5, 9, 0] } },
    sites: {
      A: { route: [r("A – Main"), r("A – Lobby")], alt: [r("A – Side path"), r("A – Courtyard")] },
      B: { route: [r("B – Main"), r("B – Lobby")], alt: [r("B – Side path"), r("Mid – Window")] },
    },
  },
  plummet: {
    template: "summit-a-main-attack-pre-aim-hard",
    players: { A: { rush: [76.4, 2, -31.6, 4.71], split: [25, 2, -44, 4.71] }, B: { rush: [28, 2, -53, 0], split: [25, 2, -44, 4.71] } },
    sites: {
      A: { route: [r("A – Main"), r("A – Lobby")], alt: [r("A – Garden"), r("A – Side path")] },
      B: { route: [r("B – Main"), r("B – Lobby")], alt: [r("B – Side path"), r("Mid – Window")] },
    },
  },
};

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const clone = (v) => JSON.parse(JSON.stringify(v));
const shareCode = (name) => crypto.createHash("sha1").update("aimlocal-set:" + name).digest("hex").slice(0, 16);

function loadJSON(file) { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); }
function docOf(data) { return typeof data.scene.doc === "string" ? JSON.parse(data.scene.doc) : data.scene.doc; }

// Every standing spot already used by a scenario of this map (floor height is right there), plus the callouts.
const trusted = {}; // mapId -> [[x, y, z]]
const callouts = {}; // mapId -> [{ name, x, z }]
function scan() {
  for (const f of fs.readdirSync(SCEN).filter((x) => x.endsWith(".json"))) {
    const doc = docOf(loadJSON(path.join(SCEN, f)));
    const map = doc.environment && doc.environment.map;
    if (!map || !MAP_SITES[map]) continue;
    const add = (pos) => { if (pos && typeof pos.x === "number") (trusted[map] = trusted[map] || []).push([pos.x, pos.y, pos.z]); };
    for (const s of doc.spawners || []) add(s.position);
    for (const q of doc.dispatchers || []) for (const t of q.routes || []) add(t.at);
    if (doc.playerSpawn) add(doc.playerSpawn.position);
  }
  for (const f of fs.readdirSync(MAPS_DIR).filter((x) => x.endsWith(".minimap.json"))) {
    const m = loadJSON(path.join(MAPS_DIR, f));
    callouts[m.map] = m.callouts || [];
  }
}
scan();

const refKey = (ref) => (typeof ref === "string" ? "c:" + ref : `p:${ref.p[0]},${ref.p[1]}:${ref.label}`);
const cleanLabel = (name) => name.replace(/\s+–\s+/g, " ").replace(/\s+/g, " ").trim();

function calloutFor(map, ref) {
  const m = /^(.*?)(?:#(\d+))?$/.exec(ref);
  const list = (callouts[map] || []).filter((c) => c.name === m[1]);
  const c = list[Number(m[2] || 0)];
  if (!c) throw new Error(`${map}: no callout "${ref}"`);
  return c;
}

// A callout point (or a known map point) as a standing spot: the nearest unused standing spot of this map
// (same floor, already in a shipped scenario) if one is close, else the point itself on the nearest floor height.
function resolveSpot(map, ref, site, used) {
  let target, label;
  if (typeof ref === "string") {
    const c = calloutFor(map, ref);
    target = { x: c.x, z: c.z };
    label = cleanLabel(c.name);
    if (!/^[ABC] /.test(label) && !/^(Mid|Attacker|Defender|Spawn|Shooter)/i.test(label)) label = `${site} ${label}`;
  } else {
    target = { x: ref.p[0], z: ref.p[1] };
    label = ref.label;
  }
  const pool = trusted[map] || [];
  let best = null, bestD = Infinity, fallback = null, fbD = Infinity;
  for (const t of pool) {
    const d = Math.hypot(t[0] - target.x, t[2] - target.z);
    if (d < fbD) { fbD = d; fallback = t; }
    if (d > 16) continue;
    const takenBy = used.find((u) => Math.hypot(u.x - t[0], u.z - t[2]) < 1.2);
    if (takenBy) continue;
    if (d < bestD) { bestD = d; best = t; }
  }
  const pick = best || fallback;
  const pos = best
    ? { x: round(best[0], 2), y: round(best[1], 2), z: round(best[2], 2) }
    : { x: round(target.x, 2), y: round(pick ? pick[1] : 0, 2), z: round(target.z, 2) };
  used.push(pos);
  return { pos, label };
}

function sitePool(map, site) {
  return (callouts[map] || [])
    .filter((c) => new RegExp(`^${site}(\\s+–|\\s+|-|$)`, "i").test(c.name))
    .filter((c) => !/spawn|ShooterTeamStart/i.test(c.name))
    .map((c) => r(c.name));
}

// Rush: the entry lane (2 spots) + 4 site spots. Split: the flank lane (2 spots) + the other site spots.
// Both lists keep their callout order, have no repeated spot, and never come out the same.
function layouts(map, site, spec) {
  const pool = (spec.pool || sitePool(map, site)).map((x) => (typeof x === "string" ? r(x) : x));
  const route = spec.route, alt = spec.alt;
  const lane = new Set([...route, ...alt].map(refKey));
  let siteRefs = pool.filter((x) => !lane.has(refKey(x)));
  const all = [...pool, ...(callouts[map] || []).filter((c) => !/spawn|ShooterTeamStart/i.test(c.name)).map((c) => r(c.name))];
  const uniq = (list) => { const seen = new Set(), out = []; for (const x of list) { const k = refKey(x); if (!seen.has(k)) { seen.add(k); out.push(x); } } return out; };
  let rush = uniq([...route.slice(0, 2), ...siteRefs, ...alt.slice(0, 2), ...route.slice(2), ...all]).slice(0, 6);
  let split = uniq([...alt.slice(0, 2), ...siteRefs.slice(-4), ...siteRefs, ...all]).slice(0, 6);
  if (rush.length < 4) throw new Error(`${map} ${site}: not enough callouts for a rush drill`);
  const key = (list) => list.map(refKey).sort().join("|");
  while (split.length > 4 && key(split) === key(rush)) split = split.slice(0, -1);
  if (key(split) === key(rush)) throw new Error(`${map} ${site}: rush and split would be the same layout`);
  return { rush, split, route, alt };
}

const ACTOR = {
  id: "actor-1",
  name: "Armed static non-respawning bot",
  body: { shape: "humanoid", headSize: 1, bodyWidth: 0.44, bodyHeight: 0, look: "kr", weapon: "vandal" },
  color: "#ff4655",
  behaviors: [
    { kind: "respawn", delay: [0.4, 0.9], mode: "never" },
    { kind: "shooter", difficulty: "hard", reaction: [0.34, 0.44], cadence: "weapon", aimErrorDeg: 2.8, maxRangeM: 80, engage: "stop", resumeDelay: [0.4, 0.8] },
  ],
};
const RULES = { duration: DURATION, scoring: "clicking", weapon: "vandal", playerMovable: true, fireMode: "hold", playerDeath: "endRound" };

function makeScenario(mapKey, site, mode, refs, laneLabels) {
  const map = MAP_SITES[mapKey], cfg = CONFIG[mapKey];
  const tpl = loadJSON(path.join(SCEN, cfg.template + ".json"));
  const doc = clone(tpl.scene.doc && typeof tpl.scene.doc === "object" ? tpl.scene.doc : JSON.parse(tpl.scene.doc));
  const name = `${map.name} — ${site} Site ${mode === "rush" ? "Rush" : "Split"}`;
  const share = shareCode(name);
  const used = [];
  const counts = new Map();
  const spawners = refs.map((ref, i) => {
    const { pos, label } = resolveSpot(mapKey, ref, site, used);
    const n = (counts.get(label) || 0) + 1; counts.set(label, n);
    return { id: `spawner-${i + 1}`, kind: "fixed", actorTemplateId: "actor-1", position: pos, size: { x: 0, y: 0, z: 0 }, maxAlive: 1, spawnDelay: [0.2, 0.5], faceTarget: true, groundSnap: true, name: `${label} ${n}` };
  });
  const [px, py, pz, yaw] = cfg.players[site][mode];
  const where = mode === "rush"
    ? `push straight in from ${cleanLabel(calloutLabel(mapKey, laneLabels.route[0], site))} onto ${site} Site. ${spawners.length} bots hold the lane and the site spots.`
    : `two lanes (${laneLabels.route.map((x) => cleanLabel(calloutLabel(mapKey, x, site))).join(" and ")} against ${laneLabels.alt.map((x) => cleanLabel(calloutLabel(mapKey, x, site))).join(" and ")}) close on ${site} Site. ${spawners.length} bots hold the flank and the site spots.`;
  const description = `${mode === "rush" ? "Rush" : "Split"} ${site}: ${where} ${DURATION} seconds. Bots shoot back.`;
  doc.meta = { id: "set-" + share, name, seed: parseInt(share.slice(0, 7), 16), createdAt: 0 };
  doc.playerSpawn = { position: { x: px, y: py, z: pz }, yaw };
  doc.spawners = spawners;
  doc.actors = [clone(ACTOR)];
  doc.rules = { ...RULES };
  delete doc.dispatchers; delete doc.playerSpawns; delete doc.props; delete doc.waves;
  const bytes = Buffer.byteLength(JSON.stringify(doc));
  const item = { createTime: STAMP, description, docBytes: bytes, featured: false, mapId: mapKey, name, parSeconds: null, playCount: 0, sceneKey: "set-" + share, shareCode: share, sort: tpl.item.sort, status: 1, type: "aim", updateTime: STAMP };
  const scene = { authorNickname: "open-aim", authorUid: "local", blockCount: (doc.blocks || []).length, createTime: STAMP, description, docBytes: bytes, name, playCount: 0, sceneHash: share, sceneKey: "set-" + share, schemaVersion: 2, shareCode: share, updateTime: STAMP, doc };
  return { file: `${map.prefix}-${site.toLowerCase()}-${mode}.json`, data: { item, scene }, spawners };
}
function calloutLabel(map, ref, site) {
  if (typeof ref !== "string") return ref.label;
  const c = calloutFor(map, ref);
  let label = cleanLabel(c.name);
  if (!/^[ABC] /.test(label) && !/^(Mid|Attacker|Defender|Spawn|Shooter)/i.test(label)) label = `${site} ${label}`;
  return label;
}

let made = 0, missing = 0;
for (const [mapKey, map] of Object.entries(MAP_SITES)) {
  const cfg = CONFIG[mapKey];
  if (!cfg) throw new Error(`${mapKey}: no config`);
  for (const site of map.sites) {
    const spec = cfg.sites[site];
    const lay = layouts(mapKey, site, spec);
    for (const mode of ["rush", "split"]) {
      const refs = mode === "rush" ? lay.rush : lay.split;
      const { file, data, spawners } = makeScenario(mapKey, site, mode, refs, { route: lay.route, alt: lay.alt });
      const target = path.join(SCEN, file);
      if (CHECK_ONLY) { if (!fs.existsSync(target)) { console.log("missing", file); missing++; } continue; }
      fs.writeFileSync(target, JSON.stringify(data, null, 1) + "\n");
      made++;
      console.log(`${file}: ${spawners.map((s) => s.name).join(", ")}`);
    }
  }
}
if (CHECK_ONLY) { console.log(missing ? `${missing} missing.` : "All rush and split scenarios are there."); process.exit(missing ? 1 : 0); }
console.log(`Wrote ${made} scenarios.`);
