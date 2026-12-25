// default-smokes-v1 (25 Dec 2026): the standard default smokes of every site on every map, as a per-map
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
// [callout, x, y, z, what it cuts off]
"use strict";

const PROPS = { agent: "omen", at: 0, life: 1800, max: 5 };

const MAPS = {
  ascent: {
    name: "Ascent",
    sites: {
      A: [["A – Platform", -82.1, 5, -61.3, "A Heaven"], ["A – Tree", -59.39, 4, -39.81, "A Tree (A Short door)"], ["A – Garden", -76.28, 8.06, -39.59, "A CT / Garden connector"]],
      B: [["Mid – Market", -73.63, 3, -10.89, "B Market"], ["B – Boathouse", -77.63, -1, 40.85, "B Boathouse (far corner)"], ["Mid – Pizza", -72.37, 3, -18.02, "Mid to B Market lane"]],
    },
  },
  duality: {
    name: "Bind",
    sites: {
      A: [["A – Tower", 25.57, 4, -128.73, "A Tower (Heaven)"], ["A – Lamps", 0.8, 2, -106.49, "A Lamps (U-Hall)"], ["A – Small room", 1.75, 2, -86.05, "A Small room"]],
      B: [["B – Window", -43.09, 5, -88.27, "B Window (Hookah)"], ["B – Hall", -49.42, 3, -129.82, "B Hall (CT)"], ["B – Garden", -55.73, 3, -91.44, "B Garden (Elbow)"]],
    },
  },
  triad: {
    name: "Haven",
    sites: {
      A: [["A – Tower", -104.73, 9, -67.21, "A Tower (Heaven)"], ["A – Garden", -46.84, 3, -31, "A CT (A Garden / A Link)"], ["A – Sewer", -79.16, 0, -34.53, "A Sewer (A Short)"]],
      B: [["B – Back room", -103.27, 3, -18.75, "B Back room (Gong)"], ["Mid – Window", -55.93, 3, -19.5, "A Link (Mid Window)"], ["C – Window", -89.93, 3, 0.1, "C Link (C Window)"]],
      C: [["C – Window", -89.93, 3, 0.1, "C Window (Garage)"], ["C – Garage", -80, 1, -1.8, "C Link (C Garage)"], ["C – Side path", -100.04, 3, 0.88, "C Platform (Side path)"]],
    },
  },
  bonsai: {
    name: "Split",
    sites: {
      A: [["A – Ramp", -47.5, 5.79, -43.3, "A Ramps"], ["A – Tower", -67.48, 6.5, -46.37, "A Heaven (A Tower)"], ["A – Screens", -88.69, 2, -56.49, "A Screens (Elbow)"]],
      B: [["B – Back room", -74.17, 3, 31.07, "B Backsite"], ["B – Tower", -52.9, 9, -1.69, "B Heaven (B Tower)"], ["B – Alley", -80.66, 4, 11.58, "B Alley (CT)"]],
    },
  },
  port: {
    name: "Icebox",
    sites: {
      A: [["Rafters", 42.5, 5, 64.5, "A Rafters"], ["Screen", 33.25, 7, 54.75, "A Screen (Nest)"], ["Pipes", 7.16, 5.75, 62.21, "A Default (Belt side)"]],
      B: [["Snowman", 44.35, 1, -22.5, "B Snowman"], ["Orange", 13, 1, 6, "B Orange"], ["Kitchen", 34.04, 4.7, 22.21, "B Kitchen (Top site)"]],
    },
  },
  canyon: {
    name: "Fracture",
    sites: {
      A: [["A Link", 13.02, 6.5, -85.78, "A Link"], ["A Rope", 10.59, 5.03, -66.63, "A Rope"], ["A Drop", 28.26, 8.53, -93.07, "A Drop"]],
      B: [["B Generator", -33.8, 5.5, -83.62, "B Generator"], ["B Tower", -56.01, 10, -91.55, "B Tower"], ["B Canteen", -31.38, 5.5, -71.11, "B Canteen"]],
    },
  },
  jam: {
    name: "Lotus",
    sites: {
      A: [["A – High ground", 50.46, 3.02, -90.1, "A Top (High ground)"], ["A – Steps", 38.61, 3.02, -82.58, "A Stairs (Steps)"], ["A – Down ramp", 60.93, 3.02, -95.16, "A Drop (Down ramp)"]],
      B: [["B – Upper level", 15.17, 5, -76.83, "B Upper (Upper level)"], ["A – Side path", 20.88, 2.95, -60.11, "A Link (A Side path)"], ["C – Passage door", -17.53, 1.5, -48.19, "C Link (C Passage door)"]],
      C: [["C – Waterfall", -19.69, 1, -67.2, "C Waterfall"], ["C – Corridor", -42.87, 5.25, -82.66, "C Hall (Corridor)"], ["C – Mound", -17.73, 1.5, -38.25, "C Link (Mound)"]],
    },
  },
  juliett: {
    name: "Sunset",
    sites: {
      A: [["A – Alley", 36.18, 7, -34.18, "A Alley (CT)"], ["A – Side path", 30, 2, -22, "A Link (Side path)"], ["A – Corner", 42, 1, -2, "A Corner (Elbow)"]],
      B: [["B – Market", -34.03, 2, 1.75, "B Market"], ["B – Boba", -48, 4, -22, "B Boba"], ["Mid – Red brick path", 4, 2, 18, "Market door (Mid)"]],
    },
  },
  rook: {
    name: "Corrode",
    sites: {
      A: [["A – Side path", -10.5, 5.01, -17.83, "A Link (Side path)"], ["A – Crane", -35.7, 6, -42.36, "A Crane"], ["A – Cubby", -7.99, 6, -55.83, "A Pocket (Cubby)"]],
      B: [["B – Platform", -29.25, 12, 35.17, "B Tower (Platform)"], ["B – Arch", -44.21, 11, 30.85, "B Arch"], ["B – Side path", -18.25, 6, 12.92, "B Link (Side path)"]],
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
      A: [["A Flowers", 48.22, 5.13, -57.53, "A Flowers"], ["A Link", 30.6, 5, -75.2, "A Link"], ["A Secret", 38.5, 3, -81.6, "A Secret"]],
      B: [["B Tower", -34.4, 6.9, -66.9, "B Tower"], ["B Hall", -45.5, 6, -55.4, "B Hall"], ["B Tunnel", -44.2, 2.5, -78.7, "B Tunnel"]],
    },
  },
  infinity: {
    name: "Abyss",
    sites: {
      A: [["A Tower", -8, 11.99, -45, "A Tower"], ["A Security", -15, 7.99, -47, "A Security"], ["A Bridge", 7.75, 10, -59, "A Bridge"]],
      B: [["B Tower", -4, 10, 53, "B Tower"], ["B Link", -20, 6, 46, "B Link"], ["B Nest", -5, 6, 39, "B Nest"]],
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

module.exports = { MAPS, PROPS, clean, list, sitesFor, propsFor, apply };
