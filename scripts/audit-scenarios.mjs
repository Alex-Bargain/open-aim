// audit-scenarios-v1 (25 Dec 2026): checks the whole scenario set with `node scripts/audit-scenarios.mjs`:
//   1. every map has a Rush and a Split scenario for every one of its sites (scripts/make-map-scenarios.mjs),
//   2. no two scenarios are the same drill (same map, player start, bot spots, bot behaviour and rules),
//   3. easy drills have no shooting bots (the card says "Bots don't shoot."; one drill says "Bots shoot back." on purpose).
// Exits 1 when a check fails.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { MAP_SITES } from "./map-sites.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCEN = path.join(ROOT, "scenarios");
const EASY_SHOOTS = new Set(["creator-sunset-peekers-strafer-easy.json"]);
const r1 = (n) => Math.round(n * 2) / 2; // half a metre: the same spot
const pos = (p) => (p && typeof p.x === "number" ? `${r1(p.x)},${r1(p.z)}` : "-");

const files = fs.readdirSync(SCEN).filter((f) => f.endsWith(".json")).sort();
const errors = [];
const byMap = {};
const signatures = new Map();
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(SCEN, f), "utf8").replace(/^\uFEFF/, ""));
  const doc = typeof d.scene.doc === "string" ? JSON.parse(d.scene.doc) : d.scene.doc;
  const map = d.item.mapId;
  if (!map) continue;
  (byMap[map] = byMap[map] || []).push({ f, d, doc });
  const spawners = (doc.spawners || []).map((s) => pos(s.position)).sort().join(" ");
  const routes = (doc.dispatchers || []).flatMap((q) => (q.routes || []).map((t) => pos(t.at))).sort().join(" ");
  const actors = JSON.stringify((doc.actors || []).map((a) => ({
    shape: a.body && a.body.shape, weapon: a.body && a.body.weapon,
    behaviors: (a.behaviors || []).map((b) => b.kind + ":" + (b.difficulty || "") + ":" + (Array.isArray(b.reaction) ? b.reaction.join("/") : "")).sort(),
  })));
  const sig = [map, pos(doc.playerSpawn && doc.playerSpawn.position), spawners, routes, JSON.stringify(doc.rules || {}), actors, JSON.stringify((doc.props || []).map((p) => [p.kind, p.position && pos(p.position)]))].join("|");
  if (signatures.has(sig)) errors.push(`${f}: same drill as ${signatures.get(sig)}`);
  else signatures.set(sig, f);
  if (/-easy\.json$/.test(f) && !EASY_SHOOTS.has(f)) {
    const shoots = (doc.actors || []).some((a) => a.body && a.body.shape === "humanoid" && (a.behaviors || []).some((b) => b.kind === "shooter"));
    if (shoots) errors.push(`${f}: easy drill, but its bots shoot`);
  }
}
for (const [mapKey, map] of Object.entries(MAP_SITES)) {
  for (const site of map.sites) {
    for (const mode of ["rush", "split"]) {
      const file = `${map.prefix}-${site.toLowerCase()}-${mode}.json`;
      if (!fs.existsSync(path.join(SCEN, file))) { errors.push(`missing ${file} (${map.name} ${site} ${mode})`); continue; }
      const d = JSON.parse(fs.readFileSync(path.join(SCEN, file), "utf8").replace(/^\uFEFF/, ""));
      if (d.item.mapId !== mapKey) errors.push(`${file}: mapId is ${d.item.mapId}, not ${mapKey}`);
      if (d.item.type !== "aim") errors.push(`${file}: type is ${d.item.type}, not aim`);
    }
  }
}
const total = files.length;
const mapRows = Object.entries(MAP_SITES).map(([k, m]) => {
  const n = (byMap[k] || []).length;
  const rs = m.sites.every((s) => fs.existsSync(path.join(SCEN, `${m.prefix}-${s.toLowerCase()}-rush.json`)) && fs.existsSync(path.join(SCEN, `${m.prefix}-${s.toLowerCase()}-split.json`)));
  return `${m.name.padEnd(9)} ${String(n).padStart(3)} scenarios  ${rs ? "rush + split: yes" : "rush + split: NO"}  (${m.sites.join(", ")})`;
});
console.log(`${total} scenarios in scenarios/.`);
console.log(mapRows.join("\n"));
if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n` + errors.map((e) => "  " + e).join("\n"));
  process.exit(1);
}
console.log("\nAll scenarios are different, every site has a Rush and a Split, and easy drills don't shoot.");
