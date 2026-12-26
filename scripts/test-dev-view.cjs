// dev-view-v1 tests: dev camera and frozen round clock from URL parameters (app/site/local/dev-view.mjs,
// tools/patch-dev-view.cjs). Run: node --test scripts/test-dev-view.cjs
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");
const { transform, EDITS, PREFIX } = require("../tools/patch-dev-view.cjs");

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["app/site/next/js", "app/site/_assets/r20261021-1/next/js"];
const MODULE = path.join(ROOT, "app/site/local/dev-view.mjs");
const DEG = Math.PI / 180;
// CRLF checkouts (Windows, .gitattributes "* text=auto") count the same: the bundle prefix ends with "\n".
const read = (dir, name) => fs.readFileSync(path.join(ROOT, dir, name), "utf8").replace(/\r\n/g, "\n");
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

let imports = 0;
function importDevView(t, search) {
  const had = Object.getOwnPropertyDescriptor(globalThis, "location");
  globalThis.location = { search };
  t.after(() => { if (had) Object.defineProperty(globalThis, "location", had); else delete globalThis.location; });
  return import(pathToFileURL(MODULE).href + "?test=" + (++imports));
}
let parseDevView;
const ready = import(pathToFileURL(MODULE).href).then((m) => { parseDevView = m.parseDevView; });

test("no dev parameter: the parser returns null, so the game is unchanged", async () => {
  await ready;
  for (const search of ["", "?", "?pw=0123456789abcdef", "?redirect=%2Faim&openAuth=login", "?devpos2=1,2,3&xdevtime=5", "?dev=1"]) {
    assert.equal(parseDevView(search), null, search);
  }
});

test("devpos, devyaw and devpitch: position in metres, yaw and pitch in radians", async () => {
  await ready;
  let v = parseDevView("?devpos=48.2,6.75,-64");
  assert.deepEqual(v.pos, [48.2, 6.75, -64]);
  assert.deepEqual([v.yaw, v.pitch, v.freeze, v.time, v.errors], [null, null, false, null, []]);
  assert.deepEqual(parseDevView("?devpos=1%2C%202%2C%203&pw=abc").pos, [1, 2, 3]);
  v = parseDevView("?devpos=-.5,+2,1e2");
  assert.deepEqual(v.pos, [-0.5, 2, 100]);

  near(parseDevView("?devyaw=0").yaw, 0);
  near(parseDevView("?devyaw=90").yaw, 90 * DEG);
  near(parseDevView("?devyaw=300").yaw, 300 * DEG);
  near(parseDevView("?devyaw=360").yaw, 0);
  near(parseDevView("?devyaw=-90").yaw, 270 * DEG);
  near(parseDevView("?devyaw=450.5").yaw, 90.5 * DEG);
  near(parseDevView("?devpitch=-6").pitch, -6 * DEG);
  near(parseDevView("?devpitch=120").pitch, 89.9 * DEG);
  near(parseDevView("?devpitch=-120").pitch, -89.9 * DEG);
  // a parameter with no value keeps the player's own value for that axis
  v = parseDevView("?devyaw&devpitch=");
  assert.deepEqual([v.yaw, v.pitch], [null, null]);
});

test("devtime: freezes the clock at seconds left; no value means the round's full time", async () => {
  await ready;
  let v = parseDevView("?devtime=30");
  assert.deepEqual([v.freeze, v.time, v.errors], [true, 30, []]);
  assert.deepEqual([parseDevView("?devtime").freeze, parseDevView("?devtime").time], [true, null]);
  assert.deepEqual([parseDevView("?devtime=").freeze, parseDevView("?devtime=").time], [true, null]);
  assert.equal(parseDevView("?devtime=0").time, 0);
  assert.equal(parseDevView("?devtime=12.5").time, 12.5);
  assert.equal(parseDevView("?devtime=-5").time, 0);
  assert.equal(parseDevView("?devtime=99999").time, 3600);
});

test("bad values are ignored and reported; unknown dev parameters are reported", async () => {
  await ready;
  let v = parseDevView("?devpos=1,2");
  assert.equal(v.pos, null);
  assert.equal(v.errors.length, 1);
  assert.match(v.errors[0], /devpos/);
  v = parseDevView("?devpos=1,2,1e999&devyaw=abc&devpitch=nan");
  assert.deepEqual([v.pos, v.yaw, v.pitch], [null, null, null]);
  assert.equal(v.errors.length, 3);
  v = parseDevView("?devtime=60s&devpitch=10");
  assert.deepEqual([v.freeze, v.time, v.errors.length], [true, null, 1]);
  near(v.pitch, 10 * DEG);
  v = parseDevView("?devyaw=90&devfoo=1&devbar=2");
  assert.equal(v.errors.length, 2);
  assert.ok(v.errors.some((line) => line.includes("devfoo")) && v.errors.some((line) => line.includes("devbar")));
});

test("the page module reads location.search: devCamera, devClock and __aimDevView", async (t) => {
  const full = await importDevView(t, "?pw=abc&devpos=10,20,30&devyaw=90&devpitch=-5&devtime=45");
  assert.deepEqual(full.devCamera().pos, [10, 20, 30]);
  near(full.devCamera().yaw, 90 * DEG);
  near(full.devCamera().pitch, -5 * DEG);
  assert.equal(full.devClock().time, 45);
  assert.equal(globalThis.__aimDevView, full.devCamera());

  const off = await importDevView(t, "?pw=abc");
  assert.equal(off.devCamera(), null);
  assert.equal(off.devClock(), null);
  assert.equal(globalThis.__aimDevView, null);

  const clock = await importDevView(t, "?devtime=20");
  assert.equal(clock.devCamera(), null);
  assert.equal(clock.devClock().time, 20);

  const hold = await importDevView(t, "?devtime");
  assert.equal(hold.devCamera(), null);
  assert.equal(hold.devClock().time, null);

  const camera = await importDevView(t, "?devyaw=270");
  assert.equal(camera.devCamera().yaw, 270 * DEG);
  assert.equal(camera.devClock(), null);
});

test("bad values give one console warning when the page loads", async (t) => {
  const warn = console.warn, lines = [];
  console.warn = (...args) => lines.push(args.join(" "));
  t.after(() => { console.warn = warn; });
  const m = await importDevView(t, "?devyaw=abc&devfoo=1");
  assert.equal(m.devCamera(), null);
  assert.equal(m.devClock(), null);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /openVaim dev view:/);
  assert.match(lines[0], /devyaw/);
  assert.match(lines[0], /devfoo/);
});

// The bundle before dev-view-v1, rebuilt by undoing each edit (each must be there exactly once).
function unpatched(name, s) {
  assert.ok(s.startsWith(PREFIX[name]), `${name}: import prefix missing`);
  s = s.slice(PREFIX[name].length);
  for (const [a, b] of EDITS[name]) {
    assert.equal(s.split(b).length - 1, 1, `${name}: patched text missing: ${b.slice(0, 70)}`);
    s = s.replace(b, () => a);
  }
  return s;
}
for (const name of Object.keys(EDITS)) {
  test(`${name}: both copies carry the patch, and re-running it changes nothing`, () => {
    const s = read(DIRS[0], name);
    assert.equal(read(DIRS[1], name), s);
    assert.equal(transform(name, s), s);
    const before = unpatched(name, s);
    assert.ok(!before.includes("dev-view-v1") && !before.includes("/local/dev-view.mjs"));
    assert.equal(transform(name, before), s);
  });
  test(`${name}: the patched bundle still parses as a module`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aim-dev-view-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, name.replace(/\.js$/, ".mjs"));
    fs.writeFileSync(file, read(DIRS[0], name));
    const run = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
  });
}
test("dev-view.mjs parses as a module", () => {
  const run = spawnSync(process.execPath, ["--check", MODULE], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});

// The patched camera code in Uf.apply, run with a stand-in camera: pos = eye point, yaw/pitch override the player.
const CAM_RE = /const __aimDevCam=__aimDevCamera\(\);if\(__aimDevCam\)\{[^}]*\}else g\.rotation\.set\(p\.pitch,p\.yaw,0,"YXZ"\)/;
function aim(snippet, view) {
  const g = { position: { set(x, y, z) { this.v = [x, y, z]; } }, rotation: { set(pitch, yaw, roll, order) { this.v = [pitch, yaw, roll, order]; } } };
  const run = new Function("__aimDevCamera", "g", "p", `const o=[];${snippet};return g`);
  return run(() => view, g, { pitch: 0.2, yaw: 1 });
}
test("patched camera: no dev view keeps the player's pose; devpos, devyaw and devpitch set the camera", () => {
  const s = read(DIRS[0], "CnrSARj_.js");
  const m = s.match(CAM_RE);
  assert.ok(m, "the dev-view camera code is in CnrSARj_.js");
  let g = aim(m[0], null);
  assert.deepEqual(g.rotation.v, [0.2, 1, 0, "YXZ"]);
  assert.equal(g.position.v, undefined);

  g = aim(m[0], { pos: [10, 20, 30], yaw: null, pitch: null });
  assert.deepEqual(g.position.v, [10, 20, 30]);
  assert.deepEqual(g.rotation.v, [0.2, 1, 0, "YXZ"]);

  g = aim(m[0], { pos: null, yaw: Math.PI / 2, pitch: -0.1 });
  assert.equal(g.position.v, undefined);
  assert.deepEqual(g.rotation.v, [-0.1, Math.PI / 2, 0, "YXZ"]);

  g = aim(m[0], { pos: [4, 5, 6], yaw: null, pitch: -0.3 });
  assert.deepEqual(g.position.v, [4, 5, 6]);
  assert.deepEqual(g.rotation.v, [-0.3, 1, 0, "YXZ"]);

  g = aim(m[0], { pos: null, yaw: null, pitch: 0.4 });
  assert.deepEqual(g.rotation.v, [0.4, 1, 0, "YXZ"]);
});

// The patched time-up check in Ku and the HUD time in ya, run with stand-ins for the round state.
const JU_RE = /const __aimDevFrozen=__aimDevClock\(\),ju=[^;]+;/;
const HUD_START = "/* dev-view-v1 */secondsLeft:";
const HUD_END = ",coverage:F.frames";
function timeUp(snippet, view, elapsed, held = 0, duration = 60) {
  const run = new Function("__aimDevClock", "de", "G", "t", `${snippet}return ju`);
  return run(() => view, { elapsed }, held, { duration: { current: duration } });
}
function hudTime(snippet, view, { elapsed = 25, held = 5, duration = 60 } = {}) {
  const run = new Function("__aimDevClock", "t", "F", "G", `return {${snippet}coverage: 0}`);
  const obj = run(() => view, { duration: { current: duration } }, { duration: elapsed }, held);
  return obj.secondsLeft;
}
const WATCH_RE = /We\(r,G=>\{([^}]*)\}\),We\(e\.displaySettings,/;
function hudWatch(body, view, g) {
  const u = { value: 30 };
  new Function("__aimDevClock", "u", "G", body)(() => view, u, g);
  return u.value;
}
test("patched clock: a frozen round never ends on time, and the HUD holds the frozen seconds", () => {
  const s = read(DIRS[0], "OkAdunfX.js");
  const ju = s.match(JU_RE);
  assert.ok(ju, "the dev-view time-up code is in OkAdunfX.js");
  assert.equal(timeUp(ju[0], null, 59.9), false);
  assert.equal(timeUp(ju[0], null, 60), true);
  assert.equal(timeUp(ju[0], null, 65, 10), false);
  assert.equal(timeUp(ju[0], null, 70, 10), true);
  assert.equal(timeUp(ju[0], { freeze: true, time: 30 }, 600), false);
  assert.equal(timeUp(ju[0], { freeze: true, time: null }, 600), false);

  const start = s.indexOf(HUD_START), end = s.indexOf(HUD_END, start);
  assert.ok(start > 0 && end > start, "the dev-view HUD time code is in OkAdunfX.js");
  const hud = s.slice(start + "/* dev-view-v1 */".length, end) + ",";
  assert.equal(hudTime(hud, null), 40);
  assert.equal(hudTime(hud, null, { elapsed: 60, held: 0 }), 0);
  assert.equal(hudTime(hud, { freeze: true, time: 30 }), 30);
  assert.equal(hudTime(hud, { freeze: true, time: 2.2 }), 3);
  assert.equal(hudTime(hud, { freeze: true, time: 0 }), 0);
  assert.equal(hudTime(hud, { freeze: true, time: null }), 60);
  assert.equal(hudTime(hud, { freeze: true, time: 30 }, { elapsed: 59, held: 50, duration: 45 }), 30);

  // The drill duration arrives after the scene load; the watcher must not put the HUD time back to full time.
  const watch = s.match(WATCH_RE);
  assert.ok(watch, "the dev-view HUD duration watcher is in OkAdunfX.js");
  assert.equal(hudWatch(watch[1], null, 60), 60);
  assert.equal(hudWatch(watch[1], { freeze: true, time: 30 }, 60), 30);
  assert.equal(hudWatch(watch[1], { freeze: true, time: 2.2 }, 60), 3);
  assert.equal(hudWatch(watch[1], { freeze: true, time: 0 }, 60), 0);
  assert.equal(hudWatch(watch[1], { freeze: true, time: null }, 60), 60);
  assert.equal(hudWatch(watch[1], { freeze: true, time: 20 }, 45), 20);
});
