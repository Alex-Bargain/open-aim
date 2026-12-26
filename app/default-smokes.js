// default-smokes-v2 (26 Dec 2026): the standard default smokes of every site on every map, as a per-map
// switch in the lobby (default-smokes-ui.js, saved in <userData>/default-smokes.json). When a map is on, its
// site smokes are added to every round of that map as scene "props" (the Omen smoke the game already draws and
// that blocks bot sight), at the spots players smoke on an execute. A round gets the smokes of its own site
// (from its name, e.g. "Ascent — A Site Rush" or "Hard-Ascent — A Main attack"; otherwise the nearest site).
//
// Spots come from standard VALORANT smoke guides (Mobalytics, ONE Esports, Dignitas, Player Assist, bo3.gg,
// Dot Esports, Sportskeeda, Eloking, TurboSmurfs: "default / execute smokes" per site). Coordinates are the
// map callouts of app/site/aim-maps/<map>.minimap.json, moved to the nearest walkable floor surface of the map
// collision (app/site/aim-maps/<map>.collision.json, walk set pawn) when the callout point was off the floor
// (in a floor pass); the y of every spot is the collision floor there;
// Pearl and Abyss have no callout points in the minimap file, so their spots are standing spots of those maps.
// v2: every spot is checked against the real map mesh (the GLB the game draws), because the engine draws the
// Omen smoke as a plain 4.1 m ball (centre y + 0.65, no wall clip): y is the collision floor, the spot is at
// least 1.5 m from a floor edge (no ledge or rim), and the ball does not pass through a wall toward a player
// (scripts/audit-smokes.mjs). Spots that failed the check were moved to the nearest clean floor point of the
// same callout; spots marked in that check's output still have no clean point near their callout.
// [callout, x, y, z, what it cuts off]
"use strict";

const PROPS = { agent: "omen", at: 0, life: 1800, max: 5 };

const MAPS = {
  ascent: {
    name: "Ascent",
    sites: {
      A: [["A – Platform", -75.5, 5, -61, "A Heaven"], ["A – Tree", -60, 4, -40, "A Tree (A Short door)"], ["A – Garden", -69.5, 4.12, -40.5, "A CT / Garden connector"]],
      B: [["Mid – Market", -74, 3, -11.5, "B Market"], ["B – Boathouse", -88.5, -2, 41, "B Boathouse (far corner)"], ["Mid – Pizza", -71, 3, -18, "Mid to B Market lane"]],
    },
  },
  duality: {
    name: "Bind",
    sites: {
      A: [["A – Tower", 28, 4, -128, "A Tower (Heaven)"], ["A – Lamps", 0.8, 2, -106.49, "A Lamps (U-Hall)"], ["A – Small room", 5, 2, -86, "A Small room"]],
      B: [["B – Window", -43.09, 5, -88.27, "B Window (Hookah)"], ["B – Hall", -49.42, 3, -129.82, "B Hall (CT)"], ["B – Garden", -55.73, 3, -91.44, "B Garden (Elbow)"]],
    },
  },
  triad: {
    name: "Haven",
    sites: {
      A: [["A – Tower", -104.73, 9, -67.21, "A Tower (Heaven)"], ["A – Garden", -46.5, 3, -31.5, "A CT (A Garden / A Link)"], ["A – Sewer", -81, 0, -34.5, "A Sewer (A Short)"]],
      B: [["B – Back room", -103.27, 3, -18.75, "B Back room (Gong)"], ["Mid – Window", -55.93, 3, -19.5, "A Link (Mid Window)"], ["C – Window", -96, 3, -0.5, "C Link (C Window)"]],
      C: [["C – Window", -96, 3, -0.5, "C Window (Garage)"], ["C – Garage", -80, 1, -1, "C Link (C Garage)"], ["C – Side path", -98.5, 3, 2, "C Platform (Side path)"]],
    },
  },
  bonsai: {
    name: "Split",
    sites: {
      A: [["A – Ramp", -47.5, 5.5, -44, "A Ramps"], ["A – Tower", -67.48, 6.5, -46.37, "A Heaven (A Tower)"], ["A – Screens", -88.69, 2, -56.49, "A Screens (Elbow)"]],
      B: [["B – Back room", -74.17, 3, 31.07, "B Backsite"], ["B – Tower", -52.9, 9, -1.69, "B Heaven (B Tower)"], ["B – Alley", -86.5, 3.75, 7.5, "B Alley (CT)"]],
    },
  },
  port: {
    name: "Icebox",
    sites: {
      A: [["Rafters", 42.5, 5, 78.5, "A Rafters"], ["Screen", 39.5, 2, 57.5, "A Screen (Nest)"], ["Pipes", -3, 5.95, 61, "A Default (Belt side)"]],
      B: [["Snowman", 48, 1, -24, "B Snowman"], ["Orange", 13, 1, 6, "B Orange"], ["Kitchen", 34.04, 4.7, 22.21, "B Kitchen (Top site)"]],
    },
  },
  canyon: {
    name: "Fracture",
    sites: {
      A: [["A Link", 15.5, 6.5, -83.5, "A Link"], ["A Rope", 10.59, 5.03, -66.63, "A Rope"], ["A Drop", 28.26, 8.53, -93.07, "A Drop"]],
      B: [["B Generator", -31, 5.5, -84, "B Generator"], ["B Tower", -49, 10.36, -92.5, "B Tower"], ["B Canteen", -31.38, 5.5, -71.11, "B Canteen"]],
    },
  },
  jam: {
    name: "Lotus",
    sites: {
      A: [["A – High ground", 53.5, 3.02, -86, "A Top (High ground)"], ["A – Steps", 38.5, 3.01, -88, "A Stairs (Steps)"], ["A – Down ramp", 62, 3.02, -96.5, "A Drop (Down ramp)"]],
      B: [["B – Upper level", 10.5, 5, -75, "B Upper (Upper level)"], ["A – Side path", 22, 3, -61, "A Link (A Side path)"], ["C – Passage door", -18, 1.5, -46.5, "C Link (C Passage door)"]],
      C: [["C – Waterfall", -19.5, 1, -69.5, "C Waterfall"], ["C – Corridor", -43, 2, -81, "C Hall (Corridor)"], ["C – Mound", -21.5, 1.42, -37.5, "C Link (Mound)"]],
    },
  },
  juliett: {
    name: "Sunset",
    sites: {
      A: [["A – Alley", 32.5, 7.85, -24.5, "A Alley (CT)"], ["A – Side path", 28.5, 3, -24.5, "A Link (Side path)"], ["A – Corner", 40.5, 1, -2, "A Corner (Elbow)"]],
      B: [["B – Market", -38, 2, -3.5, "B Market"], ["B – Boba", -51.5, 4, -20, "B Boba"], ["Mid – Red brick path", 2.5, 2, 14, "Market door (Mid)"]],
    },
  },
  rook: {
    name: "Corrode",
    sites: {
      A: [["A – Side path", -14, 5, -16, "A Link (Side path)"], ["A – Crane", -34, 6, -46, "A Crane"], ["A – Cubby", -7.99, 6, -55.83, "A Pocket (Cubby)"]],
      B: [["B – Platform", -30, 11.87, 34.5, "B Tower (Platform)"], ["B – Arch", -47.5, 8, 31.5, "B Arch"], ["B – Side path", -19.5, 6, 13, "B Link (Side path)"]],
    },
  },
  plummet: {
    name: "Summit",
    sites: {
      A: [["A – Garden", 99.25, 1, -76.75, "A Art (Garden opening)"], ["A – Cave", 121.25, 1, -95.25, "A Cave"], ["A – Hall", 86, 1, -95.25, "A Hall"]],
      B: [["B – Platform", 14.5, 5.5, -101.75, "B Tower (Platform)"], ["B – Side path", 37.75, 1, -75, "B Link (Side path)"], ["B – Gym", 31, 1, -105.25, "B Gym"]],
    },
  },
  pitt: {
    name: "Pearl",
    sites: {
      A: [["A Flowers", 49.5, 5.36, -56, "A Flowers"], ["A Link", 30, 5, -74.5, "A Link"], ["A Secret", 38.5, 3, -81.6, "A Secret"]],
      B: [["B Tower", -34.4, 6.9, -66.9, "B Tower"], ["B Hall", -41, 8.82, -55.5, "B Hall"], ["B Tunnel", -44.2, 2.5, -78.7, "B Tunnel"]],
    },
  },
  infinity: {
    name: "Abyss",
    sites: {
      A: [["A Tower", -9.5, 12, -45, "A Tower"], ["A Security", -16, 8, -48.5, "A Security"], ["A Bridge", 5.5, 8, -58, "A Bridge"]],
      B: [["B Tower", -8, 10, 53.5, "B Tower"], ["B Link", -17.5, 6, 44.5, "B Link"], ["B Nest", -8, 6, 34.5, "B Nest"]],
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
