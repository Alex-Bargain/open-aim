// default-smokes-v2 (26 Dec 2026): the standard default smokes of every site on every map, as a per-map
// switch in the lobby (default-smokes-ui.js, saved in <userData>/default-smokes.json). When a map is on, its
// site smokes are added to every round of that map as scene "props" (the Omen smoke the game already draws and
// that blocks bot sight), at the spots players smoke on an execute. A round gets the smokes of its own site
// (from its name, e.g. "Ascent — A Site Rush" or "Hard-Ascent — A Main attack"; otherwise the nearest site).
//
// v3 (26 Dec 2026): two smokes per site, the two best execute / rotation smokes of each site per the online
// guides (Turbosmurfs smoke-map pictures, ONE Esports, Esports Tales, Mobalytics, note.com and others; pictures
// saved in docs/smoke-research/online). The smoke-map circles were registered to world coordinates
// (docs/smoke-research), and every spot was re-checked against the real map mesh (the GLB the game draws) and
// moved to the nearest clean floor point of the same cut where needed. x, z = world metres, y = collision floor
// of the walk set pawn. v3 changed 9 maps (Ascent, Bind, Haven, Split, Icebox, Lotus, Sunset, Corrode, Abyss);
// v4 (26 Dec 2026) gave Fracture, Pearl and Summit the same 2-per-site list and checks, so all 12 maps have
// 2 spots per site (52 spots).
//
// The engine draws the Omen smoke as a plain 4.1 m ball (centre y + 0.65, no wall clip): every spot must pass
// scripts/audit-smokes.mjs (y is the collision floor, the spot is at least 1.5 m from a floor edge, and the ball
// does not pass through a wall toward a player). Bind A Lamps, B Elbow and B Hall have no clean floor point at
// their callout (the lanes are 4 to 6 m wide) and keep a small wall-clip budget in that script (KNOWN_BAD).
// [callout, x, y, z, what it cuts off]
"use strict";

const PROPS = { agent: "omen", at: 0, life: 1800, max: 5 };

const MAPS = {
  ascent: {
    name: "Ascent",
    sites: {
      A: [["A – Platform", -75.5, 5, -61, "A Heaven (A Rafters)"], ["A – Tree", -60.5, 1.5, -48, "A Tree (A Short door)"]],
      B: [["Mid – Market", -75, 3, -1, "B Market (Market door)"], ["B – CT", -86.5, -2, 11.5, "B CT (Defender Spawn side)"]],
    },
  },
  duality: {
    name: "Bind",
    sites: {
      A: [["A – Tower", 32.6, 4, -127.8, "A Tower (Heaven, high ground over A Site)"], ["A – Lamps", 3, 2, -109.9, "A Lamps (close corner beside A Site)"]],
      B: [["B – Elbow", -61.7, 3, -112.9, "B Elbow (side entrance to B Site)"], ["B – Hall", -40.3, 3, -128.8, "B Hall (CT rotation from Defender Spawn)"]],
    },
  },
  triad: {
    name: "Haven",
    sites: {
      A: [["A – Tower", -98, 3, -69.5, "A Heaven"], ["A – Side path", -108.5, 3, -57.5, "A Link exit (A Hell)"]],
      B: [["A Link", -93, 3, -34.5, "A Link (into B)"], ["C Link", -97, 3, -3.5, "C Link (into B)"]],
      C: [["C – CT", -107, 2, 15, "CT (C Link)"], ["C – Garage", -83, 2, 17.5, "C Garage"]],
    },
  },
  bonsai: {
    name: "Split",
    sites: {
      A: [["A – Tower", -67.48, 6.5, -46.37, "A Heaven (A Tower: high ground over A Site)"], ["A – Screens", -82.5, 1, -62, "A Screens (side door into A)"]],
      B: [["B – Heaven", -55.5, 9, 0, "B Heaven (B Rafters: high ground over B Site)"], ["B – Alley", -69, 4, 14, "B Alley (rotation into B Site)"]],
    },
  },
  port: {
    name: "Icebox",
    sites: {
      A: [["Rafters", 42.5, 5, 78.5, "A Rafters (high ground over A site)"], ["Screen", 34, 1.09, 55, "A Screen (A bottom by Screen)"]],
      B: [["Site", 21.5, 4.75, -10.5, "B Orange / top of B site (over the site, on the Orange container top)"], ["Snowman", 34.5, 1, -11.5, "B Snowman (rotation at the back, B Fence side)"]],
    },
  },
  canyon: {
    name: "Fracture",
    sites: {
      A: [["A – Rope", 10.59, 5.03, -66.63, "A Rope (blocks the way up to the high ground)"], ["A – Heaven", 15.5, 6.5, -83.5, "A Heaven (A Link: blocks the high ground over A Site)"]],
      B: [["B – Generator", -40, 5.5, -84, "B Generator (blocks the middle route into B)"], ["B – Canteen", -33.5, 5, -69, "B Canteen (blocks the rotation from Canteen)"]],
    },
  },
  jam: {
    name: "Lotus",
    sites: {
      A: [["A – Steps", 39, 3.02, -73.5, "A Stairs (corridor before the A Stairs door; blocks the rotation into A)"], ["A – High ground", 54.5, 3.02, -86, "A Top (high ground over A Site)"]],
      B: [["B – Upper level", 9.5, 3.98, -73, "B Upper (high spot at the back of B)"], ["A – Side path", 3, 2.03, -71, "C Link (C side into B)"]],
      C: [["C – Corridor", -45, 2.04, -72.5, "C Hall (back rotation)"], ["C – Waterfall", -36.5, 0.95, -67.5, "C Waterfall (side rotation)"]],
    },
  },
  juliett: {
    name: "Sunset",
    sites: {
      A: [["A – Side path", 32, -1, -14.5, "A Link (doorway from mid)"], ["A – Alley", 40, -1, -32.5, "A Alley (rotation from Defender Spawn)"]],
      B: [["B – Market", -38, 2, -3.5, "B Market"], ["B – Boba", -42, 4, -27, "B Boba (rotation behind B Site)"]],
    },
  },
  rook: {
    name: "Corrode",
    sites: {
      A: [["A – Side path", -14, 5, -16, "A Link (side door into A Site from mid)"], ["A – Crane", -33, 6, -47, "A Crane (defenders coming in behind A Site)"]],
      B: [["B – Platform", -30, 11.87, 34, "B Tower (high ground over B Site)"], ["B – Side path", -19.5, 6, 13, "B Link (side path)"]],
    },
  },
  plummet: {
    name: "Summit",
    sites: {
      A: [["A – Art", 101, 1, -84, "A Art (opening from A Art into A Garden)"], ["A – Cave", 117.5, 1, -87, "A Cave (back of A Site)"]],
      B: [["B – Tower", 12.5, 5.5, -101, "B Tower (high ground over B Site)"], ["B – Link", 26, 1, -78.5, "B Link (rotation from mid into B Site)"]],
    },
  },
  pitt: {
    name: "Pearl",
    sites: {
      A: [["A – Secret", 44, 2, -90, "A Secret side (blocks the exit from A Flowers into A Site)"], ["A – Dugout", 50.5, 3, -83, "A Dugout (blocks the view from A Dugout into A Site)"]],
      B: [["B – Tower", -25, 5.99, -72.5, "B Heaven (B Tower, blocks the high ground over B Site)"], ["B – Link", -28.5, 2.5, -54.5, "B Link (blocks the way in from Mid into B Site)"]],
    },
  },
  infinity: {
    name: "Abyss",
    sites: {
      A: [["A – Tower", 0, 12, -34, "A Tower (high ground over A Site)"], ["A – Site", 1.5, 8, -46, "A Site / A Main entrance (blocks the push from A Main onto the site)"]],
      B: [["B – Tower", -25, 10, 35.5, "B Tower (high ground over B Site)"], ["B – Link", -13.5, 6, 36.5, "B Link corridor into B Site (blocks the rotation into B Site)"]],
    },
  },
};

const parseDoc = (scene) => (typeof scene.doc === "string" ? JSON.parse(scene.doc) : scene.doc);

// { mapId: true } for the maps switched on (saved in <userData>/default-smokes.json).
function clean(raw) {
  const out = {};
  if (raw && typeof raw === "object") for (const id of Object.keys(MAPS)) if (raw[id] === true) out[id] = true;
  return out;
}

// The list the lobby switch panel shows: [{ mapId, name, sites }].
function list() {
  return Object.keys(MAPS).map((mapId) => ({ mapId, name: MAPS[mapId].name, sites: Object.keys(MAPS[mapId].sites) }));
}

// The site centres of a map: the middle of its smoke spots (to pick a site when the name has no letter).
function centre(mapId, site) {
  const s = MAPS[mapId].sites[site];
  return { x: s.reduce((n, m) => n + m[1], 0) / s.length, z: s.reduce((n, m) => n + m[3], 0) / s.length };
}

// Which site(s) a drill is about: single capital letters in its name (A, B, C) that are sites of this map;
// otherwise the site nearest to its bots or its start.
function sitesFor(mapId, scene, doc) {
  const spec = MAPS[mapId];
  if (!spec) return [];
  const ids = Object.keys(spec.sites);
  const name = String((scene && scene.name) || (doc && doc.meta && doc.meta.name) || "");
  const words = name.toUpperCase().split(/[^A-Z0-9]+/);
  const named = ids.filter((id) => words.includes(id));
  if (named.length) return named;
  const pts = [];
  for (const s of (doc && doc.spawners) || []) if (s && s.position) pts.push(s.position);
  if (doc && doc.playerSpawn && doc.playerSpawn.position) pts.push(doc.playerSpawn.position);
  if (!pts.length) return ids.slice(0, 1);
  const cx = pts.reduce((n, p) => n + p.x, 0) / pts.length, cz = pts.reduce((n, p) => n + p.z, 0) / pts.length;
  let best = ids[0], bd = Infinity;
  for (const id of ids) { const c = centre(mapId, id), d = Math.hypot(c.x - cx, c.z - cz); if (d < bd) { bd = d; best = id; } }
  return [best];
}

// The smoke props for a drill on mapId (up to PROPS.max).
function propsFor(mapId, scene, doc) {
  const spec = MAPS[mapId];
  if (!spec) return [];
  const out = [];
  for (const site of sitesFor(mapId, scene, doc)) {
    for (const [, x, y, z] of spec.sites[site]) {
      if (out.length >= PROPS.max) return out;
      out.push({ kind: "smoke", id: `default-smoke-${out.length + 1}`, position: { x, y, z }, agent: PROPS.agent, at: PROPS.at, life: PROPS.life });
    }
  }
  return out;
}

// scene with the default smokes of its map, when that map is switched on. Drills that already bring their
// own smokes (props from the Creator) are left alone.
function apply(scene, on) {
  if (!scene || !on) return scene;
  let doc;
  try { doc = parseDoc(scene); } catch { return scene; }
  if (!doc || typeof doc !== "object" || !doc.environment) return scene;
  const mapId = doc.environment.map;
  if (!on[mapId] || !MAPS[mapId]) return scene;
  if (Array.isArray(doc.props) && doc.props.some((p) => p && p.kind === "smoke")) return scene;
  const props = propsFor(mapId, scene, doc);
  if (!props.length) return scene;
  doc.props = [...(Array.isArray(doc.props) ? doc.props : []), ...props];
  return { ...scene, doc: typeof scene.doc === "string" ? JSON.stringify(doc) : doc };
}

const API = "/api/local/default-smokes";

// Lobby API (main.js): GET /api/local/default-smokes -> { maps, on }; ?map=<mapId>&set=on|off with the
// X-Aim-Local: 1 header saves one switch in ctx.state and calls ctx.save(). ctx = { state, save, sendJson }.
// Returns true when the request was this route.
function handle(requested, url, req, res, ctx) {
  if (requested !== API) return false;
  const map = url.searchParams.get("map") || "", set = url.searchParams.get("set");
  if (set !== null) {
    if (req.headers["x-aim-local"] !== "1" || !Object.hasOwn(MAPS, map) || !["on", "off"].includes(set)) { res.writeHead(400).end(); return true; }
    if (set === "on") ctx.state[map] = true; else delete ctx.state[map];
    ctx.save();
  }
  ctx.sendJson(req, res, { maps: list(), on: clean(ctx.state) });
  return true;
}

module.exports = { MAPS, PROPS, clean, list, sitesFor, propsFor, apply, handle };
