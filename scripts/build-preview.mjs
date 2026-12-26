#!/usr/bin/env node
// preview-build-v1 (26 Dec 2026): writes the hosted browser preview of openVaim.
// It starts the real local server (scripts/preview-server.cjs) and takes from it what the local browser mode
// serves: the lobby page with the openVaim theme and UI scripts built in, the training list with the added
// scenarios, and the Community Workshop cards. It lays out the trimmed static site (4 maps by default), adds
// preview/preview.js (scripts/preview-shim.js + the app modules, so drill options and scenes behave as in the
// local install) and /sw.js (map cache), and a root page that opens /aim/.
// Usage: node scripts/build-preview.mjs [--out <dir>] [--maps ascent,bonsai,triad,juliett|all] [--map-base <url>]
// With --map-base (the public URL of the map bucket, e.g. Cloudflare R2) every map stays in the lobby and the
// maps not in the preview folder load from that host. Without it the lobby lists only the maps in the folder.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = path.join(ROOT, "base");
const SITE = path.join(ROOT, "app", "site");
const MAPS_DIR = "aim-maps";
const DEFAULT_MAPS = "ascent,bonsai,triad,juliett";
const SCENES_URL = "/prod-api/api/v1/public/val/aimlab/scenes/";
const PW_ITEMS_URL = "/prod-api/api/v1/public/val/aimlab/pw/items";
// app modules the preview page runs in the browser (all plain CommonJS, no Node modules except Buffer.byteLength)
const SHIM_MODULES = [
  ["drill-shuffle", "drill-shuffle.js"],
  ["drill-tweaks", "drill-tweaks.js"],
  ["enemy-rank", "enemy-rank.js"],
  ["aim-rush-room", "aim-rush-room.js"],
  ["bot-picks", "bot-picks.js"],
  ["default-smokes", "default-smokes.js"],
  ["community-feed", "community-feed.js"],
];

const log = (message) => console.log("preview: " + message);
function fail(message) { console.error("preview: " + message); process.exit(1); }

function parseArgs(argv) {
  const opts = { out: "preview-dist", maps: DEFAULT_MAPS, mapBase: "" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => { if (i + 1 >= argv.length) fail(`missing value for ${arg}`); return argv[++i]; };
    if (arg === "--out") opts.out = next();
    else if (arg.startsWith("--out=")) opts.out = arg.slice(6);
    else if (arg === "--maps") opts.maps = next();
    else if (arg.startsWith("--maps=")) opts.maps = arg.slice(7);
    else if (arg === "--map-base") opts.mapBase = next();
    else if (arg.startsWith("--map-base=")) opts.mapBase = arg.slice(11);
    else if (arg === "--help" || arg === "-h") { console.log("usage: node scripts/build-preview.mjs [--out <dir>] [--maps <id,id,...>|all] [--map-base <url>]"); process.exit(0); }
    else fail(`unknown option ${arg}`);
  }
  if (opts.mapBase) {
    try { const url = new URL(opts.mapBase); if (!/^https?:$/.test(url.protocol)) throw new Error(); opts.mapBase = opts.mapBase.replace(/\/+$/, ""); } catch { fail("--map-base must be an http(s) URL"); }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const outDir = path.resolve(ROOT, opts.out);
const forbidden = [ROOT, BASE, SITE, path.join(ROOT, "app"), path.join(ROOT, "scripts"), path.join(ROOT, ".git"), path.join(ROOT, "base", MAPS_DIR), path.join(ROOT, "app", MAPS_DIR)];
if (forbidden.includes(outDir) || ROOT.startsWith(outDir + path.sep) || path.dirname(outDir) !== ROOT) fail(`--out must be a folder directly inside the repository (got ${opts.out})`);

const catalog = JSON.parse(fs.readFileSync(path.join(SITE, "local-api", "maps"), "utf8"));
const catalogMaps = catalog.maps.map((m) => m.id);
let bundled;
if (opts.maps === "all") bundled = catalogMaps.slice();
else {
  bundled = opts.maps.split(",").map((s) => s.trim()).filter(Boolean);
  if (!bundled.length) fail("--maps is empty");
  for (const id of bundled) if (!catalogMaps.includes(id)) fail(`unknown map "${id}" (maps: ${catalogMaps.join(", ")})`);
}
const bundledSet = new Set(bundled);
const fullLobby = !!opts.mapBase; // with a map host every map stays in the lobby

const require = createRequire(import.meta.url);
const appModule = (name) => require(path.join(ROOT, "app", name));

// ---------- copy helpers ----------
function copyTree(srcDir, destDir, keep) {
  let count = 0, bytes = 0;
  const walk = (src, dest, rel) => {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const relPath = rel ? rel + "/" + entry.name : entry.name;
      const from = path.join(src, entry.name);
      const isDir = entry.isDirectory();
      if (!isDir && !entry.isFile()) continue;
      if (keep && !keep(relPath, entry.name, isDir)) continue;
      if (isDir && entry.name === "__self__") {
        // base ships some files as __self__: Pages serves them at the folder URL (…/workshop/ → index.html)
        walk(from, dest, rel);
      } else if (!isDir && entry.name === "__self__") {
        const to = path.join(dest, "index.html");
        fs.copyFileSync(from, to); count++; bytes += fs.statSync(to).size;
      } else if (isDir) {
        walk(from, path.join(dest, entry.name), relPath);
      } else {
        const to = path.join(dest, entry.name);
        fs.copyFileSync(from, to); count++; bytes += fs.statSync(to).size;
      }
    }
  };
  walk(srcDir, destDir, "");
  return { count, bytes };
}

// app/site/aim-viewmodel holds the stock weapon viewmodels (default-*.bin/json/png, <weapon>.*, viewmodel.*, jett.*),
// the gun buddies and the .mjs runtime modules the game bundle imports; the rest (~1.1 GB) is extra skins.
const STOCK_VIEWMODEL = /^(default-|gun-budd|gun\.|arms\.|muzzle\.|smoke-|viewmodel[.-]|jett[.-]|(ares|bucky|bulldog|classic|frenzy|ghost|guardian|judge|knife|marshal|melee|odin|operator|phantom|sheriff|spectre|stinger|vandal|shorty|outlaw|bandit|warden|headhunter|tourdeforce)[.-])/i;

function siteKeep(rel, name, isDir) {
  if (rel === "aim-viewmodel" || rel.startsWith("aim-viewmodel/")) {
    if (isDir) return rel === "aim-viewmodel"; // enter the top folder only (the one subfolder is skin effects)
    return name.endsWith(".mjs") || STOCK_VIEWMODEL.test(name);
  }
  if (!isDir && rel === "local-api/maps") return false; // written filtered below
  if (!isDir && rel.startsWith(MAPS_DIR + "/")) {
    const id = name.split(".")[0];
    if (catalogMaps.includes(id) && !bundledSet.has(id)) return /\.(cover|slice)\.(webp|png)$/i.test(name); // art only; the map files stay out
  }
  return true;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

// Every map file (both folders) decides the cache name /sw.js uses: a changed map is downloaded again.
function mapVersion() {
  const hash = crypto.createHash("sha256");
  for (const dir of [path.join(BASE, MAPS_DIR), path.join(SITE, MAPS_DIR)]) {
    for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      const stat = fs.statSync(file);
      if (!stat.isFile()) continue;
      hash.update(name + ":" + stat.size + ":");
      const fd = fs.openSync(file, "r");
      try {
        const head = Buffer.alloc(Math.min(262144, stat.size));
        fs.readSync(fd, head, 0, head.length, 0);
        hash.update(head);
        if (stat.size > head.length) {
          const tail = Buffer.alloc(Math.min(65536, stat.size - head.length));
          fs.readSync(fd, tail, 0, tail.length, stat.size - tail.length);
          hash.update(tail);
        }
      } finally { fs.closeSync(fd); }
    }
  }
  return hash.digest("hex").slice(0, 12);
}

// ---------- the real local server (plain Node, Electron stubbed) ----------
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

async function startSnapshotServer() {
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ov-preview-profile-"));
  const child = spawn(process.execPath, [path.join(ROOT, "scripts", "preview-server.cjs"), "--port=" + port], { cwd: ROOT, env: { ...process.env, PREVIEW_PROFILE: profile }, stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("local server did not start in 120 s\n" + output.slice(-2000))); }, 120000);
    child.stdout.on("data", (chunk) => { output += chunk; if (output.includes("PREVIEW SERVER READY")) { clearTimeout(timer); resolve(); } });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`local server exited (${code})\n${output.slice(-2000)}`)); });
  });
  const stop = () => { try { child.stdin.end(); } catch {} try { child.kill("SIGTERM"); } catch {} setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 300).unref(); };
  return { base: `http://127.0.0.1:${port}`, stop };
}

async function getText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  return res.text();
}
async function getJson(url) { return JSON.parse(await getText(url)); }

// ---------- the page script and the map service worker ----------
function pageScript(config) {
  const parts = [
    "// preview-v1 (26 Dec 2026): written by scripts/build-preview.mjs from scripts/preview-shim.js and the app modules.",
    "(function () {",
    '"use strict";',
    "const Buffer = { byteLength: (text) => new TextEncoder().encode(String(text)).length }; // the app modules are Node CommonJS",
    "const __mods = {};",
  ];
  for (const [name, file] of SHIM_MODULES) {
    const source = fs.readFileSync(path.join(ROOT, "app", file), "utf8");
    parts.push(`__mods[${JSON.stringify(name)}] = (function () { const module = { exports: {} }; const exports = module.exports;\n${source}\nreturn module.exports; })();`);
  }
  parts.push(`const CONFIG = ${JSON.stringify(config)};`);
  parts.push(fs.readFileSync(path.join(ROOT, "scripts", "preview-shim.js"), "utf8"));
  parts.push("})();");
  return parts.join("\n") + "\n";
}

function workerScript(version, mapBase) {
  return `// preview-sw-v1 (26 Dec 2026): written by scripts/build-preview.mjs. Keeps map files in the browser cache, so a
// map downloads once (72 to 88 MB); later visits and later drills on that map load it from disk.
// Maps in the preview folder come from this site (/aim-maps/…); the others come from the map host when one is set.
"use strict";
const CACHE = "openvaim-maps-${version}";
const MAP_BASE = ${JSON.stringify(mapBase)};
let host = null;
try { host = new URL(MAP_BASE + "/"); } catch {}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("openvaim-maps-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  const local = url.origin === self.location.origin && url.pathname.startsWith("/aim-maps/");
  const remote = !!(host && url.origin === host.origin && url.pathname.startsWith(host.pathname));
  if (!local && !remote) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (!res.ok || res.status !== 200) return res;
    // Read the whole map file, then store and return it: Cache.put() on a cloned live stream failed for the
    // 76 MB map file behind the preview proxy ("Cache.put() encountered a network error").
    const bytes = await res.arrayBuffer();
    const headers = [...res.headers];
    event.waitUntil(cache.put(req, new Response(bytes, { status: 200, headers })).catch((err) => console.warn("preview cache:", req.url, err && err.message)));
    return new Response(bytes, { status: 200, headers });
  })());
});
`;
}

// ---------- build ----------
async function main() {
  // 1. the training set (scenarios/*.json → app/training-set.json), the same file the local install uses
  const built = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-scenarios.mjs")], { cwd: ROOT, stdio: "inherit" });
  if (built.status !== 0) throw new Error("scripts/build-scenarios.mjs failed");

  // 2. static site: base, then app/site over it (minus the heavy parts the preview does not carry)
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const fromBase = copyTree(BASE, outDir, null);
  const fromSite = copyTree(SITE, outDir, siteKeep);
  let studio = { count: 0, bytes: 0 };
  if (fs.existsSync(path.join(ROOT, "app", "studio"))) studio = copyTree(path.join(ROOT, "app", "studio"), path.join(outDir, "studio"), null);
  log(`static files: base ${fromBase.count}, site ${fromSite.count}, studio ${studio.count}`);

  // 3. the local server: lobby page, workshop list, community cards
  const server = await startSnapshotServer();
  let lobbyPage, workshop, cards;
  try {
    lobbyPage = await getText(server.base + "/aim");
    workshop = await getJson(server.base + "/prod-api/api/v1/public/val/aimlab/workshop");
    cards = [];
    const seen = new Set();
    for (let page = 1; page <= 40; page++) {
      const batch = await getJson(`${server.base}${PW_ITEMS_URL}?pageNum=${page}&pageSize=100&sort=WEEK_HOT`);
      const list = (batch && batch.data && batch.data.list) || [];
      for (const card of list) if (card && card.code && !seen.has(card.code)) { seen.add(card.code); cards.push(card); }
      if (list.length < 100) break;
    }
  } finally {
    server.stop();
  }

  // lobby page: the preview script must run before the game scripts
  if (!/<head[^>]*>/i.test(lobbyPage)) throw new Error("/aim did not return an HTML page with <head>");
  const page = lobbyPage.replace(/<head[^>]*>/i, (head) => head + '<script src="/preview/preview.js"></script>');
  fs.mkdirSync(path.join(outDir, "aim"), { recursive: true });
  fs.writeFileSync(path.join(outDir, "aim", "index.html"), page);

  // lobby lists: with a map host all maps stay; without one only the maps in this folder (and drills on them)
  if (!fullLobby) {
    const keepItem = (item) => !!item && (!item.mapId || bundledSet.has(item.mapId));
    workshop.data = (workshop.data || []).filter(keepItem);
    catalog.maps = catalog.maps.filter((m) => bundledSet.has(m.id));
    cards = cards.filter(keepItem);
  }
  writeJson(path.join(outDir, "local-api", "maps"), catalog);
  // base ships a stock workshop list as a plain file named "workshop"; the folder form (workshop/index.html) replaces it
  const workshopFile = path.join(outDir, "prod-api", "api", "v1", "public", "val", "aimlab", "workshop");
  fs.rmSync(workshopFile, { force: true });
  writeJson(path.join(workshopFile, "index.html"), workshop);

  // 4. scenes and drill helpers: the added scenarios as static scene files, drill plans for the lobby
  const trainingSet = require(path.join(ROOT, "app", "training-set.json"));
  const drillPlan = appModule("drill-plan.js");
  const drillTweaks = appModule("drill-tweaks.js");
  const packaged = {}, tracking = {};
  let plans = 0;
  for (const [code, scene] of Object.entries(trainingSet.scenes)) {
    const doc = typeof scene === "string" ? JSON.parse(scene) : scene;
    writeJson(path.join(outDir, "prod-api", "api", "v1", "public", "val", "aimlab", "scenes", code), { code: "00000", data: doc, msg: "", local: true });
    const item = (trainingSet.items || []).find((i) => i && i.shareCode === code);
    packaged[code] = { type: item && item.type ? item.type : null };
    tracking[code] = !!drillTweaks.isTracking(doc);
    try {
      const plan = drillPlan.plan(doc);
      if (plan) { writeJson(path.join(outDir, "preview", "data", "plans", code + ".json"), plan); plans++; }
    } catch {}
  }
  for (const code of fs.readdirSync(path.join(BASE, "prod-api", "api", "v1", "public", "val", "aimlab", "scenes"))) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(BASE, "prod-api", "api", "v1", "public", "val", "aimlab", "scenes", code), "utf8"));
      const plan = drillPlan.plan(raw.data || raw);
      if (plan) { writeJson(path.join(outDir, "preview", "data", "plans", code + ".json"), plan); plans++; }
    } catch {}
  }
  log(`scenes: ${Object.keys(packaged).length} added, ${plans} drill plans`);

  // 5. community cards (the lobby's Community Workshop tab reads them from preview/data/community-cards.json)
  writeJson(path.join(outDir, "preview", "data", "community-cards.json"), cards);
  log(`community cards: ${cards.length}`);

  // 6. page script and service worker
  const version = mapVersion();
  const config = { version, maps: bundled, mapBase: opts.mapBase, packaged, tracking };
  fs.mkdirSync(path.join(outDir, "preview"), { recursive: true });
  fs.writeFileSync(path.join(outDir, "preview", "preview.js"), pageScript(config));
  fs.writeFileSync(path.join(outDir, "sw.js"), workerScript(version, opts.mapBase));

  // 7. root page and Pages marker
  fs.writeFileSync(path.join(outDir, "index.html"), '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/aim/"><title>openVaim preview</title><a href="/aim/">Open the openVaim preview</a>\n');
  fs.writeFileSync(path.join(outDir, ".nojekyll"), "");

  log(`done: ${outDir}`);
  log(`maps in preview folder: ${bundled.join(", ")} (cache version ${version})${opts.mapBase ? `; other maps from ${opts.mapBase}` : "; no map host: lobby shows these maps only"}`);
}

main().catch((err) => { console.error("preview: " + (err && err.stack || err)); process.exit(1); });
