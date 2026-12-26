// preview-build-v1 tests: the hosted browser preview build (scripts/build-preview.mjs).
// Run: node --test scripts/test-preview-build.cjs   (needs the game files in base/ and app/site/; no npm install)
"use strict";
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "preview-dist-test");
const at = (rel) => path.join(OUT, rel);
const read = (rel) => fs.readFileSync(at(rel), "utf8");
const json = (rel) => JSON.parse(read(rel));

function build(args) {
  const run = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-preview.mjs"), "--out", "preview-dist-test", ...args], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
  assert.equal(run.status, 0, `preview build failed:\n${run.stdout}\n${run.stderr}`);
}
after(() => fs.rmSync(OUT, { recursive: true, force: true }));

test("trimmed build keeps one map and the lobby lists only that map", () => {
  build(["--maps", "ascent"]);
  assert.deepEqual(json("local-api/maps").maps.map((m) => m.id), ["ascent"]);
  const workshop = json("prod-api/api/v1/public/val/aimlab/workshop/index.html");
  assert.ok(workshop.data.length > 20);
  assert.ok(workshop.data.every((item) => !item.mapId || item.mapId === "ascent"), "drills on other maps stay out of the lobby");

  // lobby page: the preview script runs before the game scripts; the script and the map cache worker are written
  assert.match(read("aim/index.html"), /<head[^>]*><script src="\/preview\/preview\.js"><\/script>/);
  const script = read("preview/preview.js");
  assert.match(script, /^\/\/ preview-v1/);
  assert.ok(script.includes('__mods["default-smokes"]') && script.includes("const CONFIG = {"));
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "openvaim-maps-[0-9a-f]{12}";/);
  assert.match(sw, /const MAP_BASE = "";/);

  // an added scenario is a static scene file in the shape the local server sends; its drill plan is ready for the lobby
  const scene = json("prod-api/api/v1/public/val/aimlab/scenes/cbb1082cd3a954cd");
  assert.equal(scene.code, "00000");
  assert.equal(scene.local, true);
  assert.equal(typeof scene.data, "object");
  assert.ok(json("preview/data/plans/cbb1082cd3a954cd.json").map);
  assert.ok(json("preview/data/community-cards.json").length > 50);

  // map files: the bundled map is in the folder, other maps keep only their cover art
  assert.ok(fs.existsSync(at("aim-maps/ascent.glb")));
  assert.ok(!fs.existsSync(at("aim-maps/bonsai.glb")));
  assert.ok(fs.existsSync(at("aim-maps/bonsai.cover.webp")));

  // viewmodels: stock weapons and the runtime modules stay, the extra skins (about 1.1 GB) stay out
  assert.ok(fs.existsSync(at("aim-viewmodel/default-vandal.bin")));
  assert.ok(fs.existsSync(at("aim-viewmodel/vandal-runtime.mjs")));
  assert.ok(fs.existsSync(at("aim-viewmodel/gun-buddies.json")));
  assert.ok(!fs.existsSync(at("aim-viewmodel/kuronami-vandal-standard.json")));
  assert.ok(!fs.existsSync(at("aim-viewmodel/kuronami-vandal-standard-body-color.png")));
  assert.ok(fs.existsSync(at("studio/vendor/three.module.js")));
});

test("map host build keeps every map in the lobby and points other maps at the host", () => {
  build(["--maps", "ascent", "--map-base", "https://maps.example.com/"]);
  assert.equal(json("local-api/maps").maps.length, 15);
  assert.ok(json("prod-api/api/v1/public/val/aimlab/workshop/index.html").data.some((item) => item.mapId === "bonsai"));
  assert.match(read("sw.js"), /const MAP_BASE = "https:\/\/maps\.example\.com";/);
  assert.ok(read("preview/preview.js").includes('"mapBase":"https://maps.example.com"'));
  assert.ok(read("preview/preview.js").includes('"maps":["ascent"]'));
  assert.ok(!fs.existsSync(at("aim-maps/bonsai.glb")), "maps outside the folder come from the host, not from Pages");
});

test("bad arguments fail before touching the output folder", () => {
  for (const args of [["--maps", "nope"], ["--map-base", "not a url"], ["--out", ".."], ["--wat"]]) {
    const run = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-preview.mjs"), ...(args[0] === "--out" ? [] : ["--out", "preview-dist-test"]), ...args], { cwd: ROOT, encoding: "utf8", timeout: 60000 });
    assert.notEqual(run.status, 0, `expected failure for ${args.join(" ")}`);
  }
});
