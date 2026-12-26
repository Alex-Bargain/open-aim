// bot-picks-v1 tests: the lobby API /api/local/bot-picks (app/bot-picks.js) and the scene it edits. Uses the real
// Ascent A Rush scenario as the drill. Run: node --test scripts/test-bot-picks.cjs
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const botPicks = require("../app/bot-picks.js");

const API = "/api/local/bot-picks";
const source = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "scenarios", "ascent-a-rush.json"), "utf-8"));
const CODE = source.item.shareCode;
const scene = source.scene;
const doc = () => (typeof scene.doc === "string" ? JSON.parse(scene.doc) : JSON.parse(JSON.stringify(scene.doc)));
const FIXED = doc().spawners.filter((s) => s.kind === "fixed").map((s) => ({ id: s.id, name: s.name }));
const BOTS = FIXED.map((s) => ({ id: s.id, name: s.name, count: 1 }));

// A small stand-in for main.js: the same JSON reply, the handler under test, the saved file in a temp dir.
async function lobby(t, { trainingSet, mine = [], picks = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ov-botpicks-"));
  const file = path.join(dir, "bot-picks.json");
  let saves = 0;
  const save = () => { saves++; fs.writeFileSync(file, JSON.stringify(picks)); };
  const sendJson = (req, res, value) => {
    const body = Buffer.from(JSON.stringify(value), "utf-8");
    res.writeHead(200, { "Content-Type": "application/json", "Content-Length": body.length, "Cache-Control": "no-cache" });
    res.end(req.method === "HEAD" ? undefined : body);
  };
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (!botPicks.handle(decodeURIComponent(url.pathname), url, req, res, { trainingSet, mine, picks, save, sendJson })) res.writeHead(404).end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => { srv.closeAllConnections?.(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = (query = "", headers = {}) => fetch(`${base}${API}${query ? "?" + query : ""}`, { headers });
  const get = (code = CODE) => call("code=" + encodeURIComponent(code));
  const set = (value, code = CODE, headers = { "X-Aim-Local": "1" }) => call(`code=${encodeURIComponent(code)}&set=${encodeURIComponent(typeof value === "string" ? value : JSON.stringify(value))}`, headers);
  return { base, file, picks, saves: () => saves, call, get, set };
}
const trainingSet = () => ({ scenes: { [CODE]: scene }, items: [source.item] });

test("lists the fixed bot spots of a drill, none switched off", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  const res = await api.get();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.code, CODE);
  assert.equal(body.mapId, "ascent");
  assert.equal(body.bots.length, 6);
  assert.deepEqual(body.bots, BOTS);
  assert.deepEqual(body.off, []);
});

test("an unknown drill code lists no spots", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  const res = await api.get("ffffffffffffffff");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { code: "ffffffffffffffff", mapId: null, bots: [], off: [] });
});

test("rejects a drill code that is not 16 hex characters", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  for (const code of ["", "abc", CODE + "0", CODE.slice(0, 15) + "g", "zzzzzzzzzzzzzzzz"]) {
    const res = await api.call("code=" + encodeURIComponent(code), { "X-Aim-Local": "1" });
    assert.equal(res.status, 400, JSON.stringify(code));
  }
  let res = await api.call("", { "X-Aim-Local": "1" });
  assert.equal(res.status, 400);
  res = await api.call("code=abc&set=" + encodeURIComponent('{"off":["spawner-1"]}'), { "X-Aim-Local": "1" });
  assert.equal(res.status, 400);
  assert.deepEqual(api.picks, {});
  assert.equal(api.saves(), 0);
});

test("switches bot spots off, keeps only real spots, and saves the pick", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  let res = await api.set({ off: ["spawner-3", "bogus", "spawner-3", "area-1"] });
  assert.equal(res.status, 200);
  let body = await res.json();
  assert.deepEqual(body.off, ["spawner-3"]);
  assert.deepEqual(body.bots, BOTS);
  assert.equal(body.mapId, "ascent");
  assert.deepEqual(api.picks, { [CODE]: { off: ["spawner-3"] } });
  assert.equal(fs.readFileSync(api.file, "utf-8"), JSON.stringify({ [CODE]: { off: ["spawner-3"] } }));
  assert.equal(api.saves(), 1);

  // the GET still lists every spot (to switch one back on) and the saved pick
  body = await (await api.get()).json();
  assert.deepEqual(body.off, ["spawner-3"]);
  assert.deepEqual(body.bots, BOTS);

  // a second spot adds to the pick
  body = await (await api.set({ off: ["spawner-3", "spawner-5"] })).json();
  assert.deepEqual(body.off, ["spawner-3", "spawner-5"]);
  assert.deepEqual(api.picks, { [CODE]: { off: ["spawner-3", "spawner-5"] } });

  // nothing off, or only ids that are not bot spots: the entry is removed
  let saves = api.saves();
  for (const pick of [{ off: [] }, { off: ["bogus"] }, {}, null]) {
    body = await (await api.set(pick)).json();
    assert.deepEqual(body.off, [], JSON.stringify(pick));
    assert.deepEqual(api.picks, {}, JSON.stringify(pick));
    assert.equal(fs.readFileSync(api.file, "utf-8"), "{}");
    assert.equal(api.saves(), ++saves);
  }
});

test("does not save a pick without the X-Aim-Local header", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  for (const headers of [{}, { "X-Aim-Local": "0" }]) {
    const res = await api.set({ off: ["spawner-3"] }, CODE, headers);
    assert.equal(res.status, 400);
    assert.equal(await res.text(), "");
  }
  assert.deepEqual(api.picks, {});
  assert.equal(api.saves(), 0);
});

test("rejects bad JSON and a set on an unknown drill", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  let res = await api.set("{not json");
  assert.equal(res.status, 400);
  res = await api.set({ off: ["spawner-3"] }, "ffffffffffffffff");
  assert.equal(res.status, 404);
  assert.deepEqual(api.picks, {});
  assert.equal(api.saves(), 0);
});

test("finds a player's own drill in mine, with no mapId for it", async (t) => {
  const api = await lobby(t, { trainingSet: { scenes: {}, items: [] }, mine: [{ item: { shareCode: CODE }, scene }] });
  let body = await (await api.get()).json();
  assert.deepEqual(body, { code: CODE, mapId: null, bots: BOTS, off: [] });
  body = await (await api.set({ off: ["spawner-2"] })).json();
  assert.deepEqual(body.off, ["spawner-2"]);
  assert.deepEqual(api.picks, { [CODE]: { off: ["spawner-2"] } });
});

test("a scene with fewer than two fixed spots has no bot spots and keeps no pick", async (t) => {
  const one = { name: "One bot", doc: JSON.stringify({ spawners: [
    { id: "spawner-1", kind: "fixed", position: { x: 0, y: 0, z: 0 } },
    { id: "area-1", kind: "area", position: { x: 0, y: 0, z: 0 } },
  ] }) };
  const api = await lobby(t, { trainingSet: { scenes: { [CODE]: one }, items: [{ shareCode: CODE, mapId: "ascent" }] } });
  let body = await (await api.get()).json();
  assert.deepEqual(body.bots, []);
  assert.equal(body.mapId, "ascent");
  body = await (await api.set({ off: ["spawner-1"] })).json();
  assert.deepEqual(body.off, []);
  assert.deepEqual(api.picks, {});
});

test("answers only its own route", async (t) => {
  const api = await lobby(t, { trainingSet: trainingSet() });
  for (const p of ["/api/local/other", "/api/local/bot-picks/", "/api/local/bot-picks-extra"]) {
    const res = await fetch(api.base + p);
    assert.equal(res.status, 404, p);
  }
});

test("apply removes the switched-off spots and fixes a random spawner pick", () => {
  const base = doc();
  base.rules = { ...(base.rules || {}), spawnerPick: { pool: ["spawner-1", "spawner-3", "spawner-5"], count: 3 } };
  const picked = { ...scene, doc: JSON.stringify(base) };
  const out = botPicks.apply(picked, { off: ["spawner-3"] });
  assert.notEqual(out, picked);
  const outDoc = JSON.parse(out.doc);
  assert.deepEqual(outDoc.spawners.map((s) => s.id), base.spawners.filter((s) => s.id !== "spawner-3").map((s) => s.id));
  assert.deepEqual(outDoc.rules.spawnerPick, { pool: ["spawner-1", "spawner-5"], count: 2 });
  assert.deepEqual(JSON.parse(picked.doc).rules.spawnerPick.pool, ["spawner-1", "spawner-3", "spawner-5"], "input scene changed");
  assert.equal(JSON.parse(picked.doc).spawners.length, base.spawners.length, "input scene changed");

  // nothing off, every spot off, or ids that are not in this drill: the drill as it is
  assert.equal(botPicks.apply(picked, {}), picked);
  assert.equal(botPicks.apply(picked, { off: FIXED.map((s) => s.id) }), picked);
  assert.equal(botPicks.apply(picked, { off: ["nope-1"] }), picked);
});
