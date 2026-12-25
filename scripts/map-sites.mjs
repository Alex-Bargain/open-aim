// map-sites-v1: every real map in scenarios/ and its bomb sites (A, B, C).
// Used by scripts/make-map-scenarios.mjs (makes the rush and split drills) and scripts/audit-scenarios.mjs.
export const MAP_SITES = {
  ascent: { name: "Ascent", prefix: "ascent", sites: ["A", "B"] },
  duality: { name: "Bind", prefix: "bind", sites: ["A", "B"] },
  bonsai: { name: "Split", prefix: "split", sites: ["A", "B"] },
  triad: { name: "Haven", prefix: "haven", sites: ["A", "B", "C"] },
  port: { name: "Icebox", prefix: "icebox", sites: ["A", "B"] },
  canyon: { name: "Fracture", prefix: "fracture", sites: ["A", "B"] },
  pitt: { name: "Pearl", prefix: "pearl", sites: ["A", "B"] },
  jam: { name: "Lotus", prefix: "lotus", sites: ["A", "B", "C"] },
  juliett: { name: "Sunset", prefix: "sunset", sites: ["A", "B"] },
  infinity: { name: "Abyss", prefix: "abyss", sites: ["A", "B"] },
  rook: { name: "Corrode", prefix: "corrode", sites: ["A", "B"] },
  plummet: { name: "Summit", prefix: "summit", sites: ["A", "B"] },
};
