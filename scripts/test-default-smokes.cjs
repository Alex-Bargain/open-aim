// default-smokes-v1 tests: the lobby API /api/local/default-smokes (app/default-smokes.js) and the smoke props a
// switched-on map adds to the drills it serves. Run: node --test scripts/test-default-smokes.cjs
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const defaultSmokes = require("../app/default-smokes.js");

const API = "/api/local/default-smokes";
const MAP_IDS = Object.keys(defaultSmokes.MAPS);

// A small stand-in for main.js: the same JSON reply, the handler under test, the saved file in a temp dir.
async function lobby(t, state) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ov-smokes-"));
  const file = path.join(dir, "default-smokes.json");
  let saves = 0;
  const save = () => { saves++; fs.writeFileSync(file, JSON.stringify(state)); };
  const sendJson = (req, res, value) => {
    const body = Buffer.from(JSON.stringify(value), "utf-8");
    res.writeHead(200, { "Content-Type": "application/json", "Content-Length": body.length, "Cache-Control": "no-cache" });
    res.end(req.method === "HEAD" ? undefined : body);
  };
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (!defaultSmokes.handle(decodeURIComponent(url.pathname), url, req, res, { state, save, sendJson })) res.writeHead(404).end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => { srv.closeAllConnections?.(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = (query = "", headers = {}) => fetch(`${base}${API}${query ? "?" + query : ""}`, { headers });
  const set = (map, value, headers = { "X-Aim-Local": "1" }) => call(`map=${encodeURIComponent(map)}&set=${value}`, headers);
  return { base, file, state, saves: () => saves, call, set };
}

test("lists every map with its sites, and nothing is on by default", async (t) => {
  const api = await lobby(t, {});
  const res = await api.call();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.maps.length, 12);
  assert.deepEqual(body.maps, defaultSmokes.list());
  for (const m of body.maps) {
    assert.match(m.mapId, /^[a-z]+$/);
    assert.ok(m.name.length > 0, m.mapId);
    assert.deepEqual(m.sites, Object.keys(defaultSmokes.MAPS[m.mapId].sites));
    assert.ok(m.sites.length >= 2, m.mapId);
  }
  const spots = MAP_IDS.reduce((n, id) => n + Object.values(defaultSmokes.MAPS[id].sites).reduce((k, list) => k + list.length, 0), 0);
  assert.equal(spots, 58); // 9 maps x 2 per site (40) + Fracture, Pearl, Summit x 3 per site (18)
  assert.deepEqual(body.on, {});
});

test("reports only the switches of real maps and only when they are on", async (t) => {
  const api = await lobby(t, { ascent: true, duality: "yes", nope: true, constructor: true });
  const body = await (await api.call()).json();
  assert.deepEqual(body.on, { ascent: true });
  assert.deepEqual(defaultSmokes.clean({ ascent: true, jam: false, nope: true }), { ascent: true });
});

test("turns a map on and off, saves each change, and reads the switch back", async (t) => {
  const api = await lobby(t, {});
  let res = await api.set("ascent", "on");
  assert.equal(res.status, 200);
  let body = await res.json();
  assert.deepEqual(body.on, { ascent: true });
  assert.equal(body.maps.length, 12);
  assert.deepEqual(api.state, { ascent: true });
  assert.equal(fs.readFileSync(api.file, "utf-8"), JSON.stringify({ ascent: true }));
  assert.equal(api.saves(), 1);

  res = await api.set("ascent", "off");
  assert.equal(res.status, 200);
  body = await res.json();
  assert.deepEqual(body.on, {});
  assert.deepEqual(api.state, {});
  assert.equal(fs.readFileSync(api.file, "utf-8"), "{}");
  assert.equal(api.saves(), 2);

  await api.set("pitt", "on");
  await api.set("infinity", "on");
  body = await (await api.call()).json();
  assert.deepEqual(body.on, { pitt: true, infinity: true });
  assert.equal(api.saves(), 4);
});

test("does not change anything without the X-Aim-Local header", async (t) => {
  const api = await lobby(t, {});
  for (const headers of [{}, { "X-Aim-Local": "0" }, { "X-Aim-Local": "true" }]) {
    const res = await api.set("ascent", "on", headers);
    assert.equal(res.status, 400);
    assert.equal(await res.text(), "");
  }
  assert.deepEqual(api.state, {});
  assert.equal(api.saves(), 0);
});

test("rejects unknown maps and bad set values", async (t) => {
  const api = await lobby(t, {});
  for (const q of ["map=nope&set=on", "map=constructor&set=on", "map=__proto__&set=on", "map=ascent&set=maybe", "map=ascent&set=", "map=&set=on", "set=on"]) {
    const res = await api.call(q, { "X-Aim-Local": "1" });
    assert.equal(res.status, 400, q);
  }
  // a read with an unknown map, or with set but no map, still changes nothing
  for (const q of ["map=nope", "map=constructor"]) {
    const res = await api.call(q);
    assert.equal(res.status, 200, q);
    assert.deepEqual((await res.json()).on, {});
  }
  assert.equal((await api.call("map=nope&set=on")).status, 400);
  assert.deepEqual(api.state, {});
  assert.equal(api.saves(), 0);
});

test("answers only its own route", async (t) => {
  const api = await lobby(t, {});
  for (const p of ["/api/local/other", "/api/local/default-smokes/", "/api/local/default-smokes-extra"]) {
    const res = await fetch(api.base + p);
    assert.equal(res.status, 404, p);
  }
});

test("every map and site adds exactly that site's smoke spots", () => {
  for (const [mapId, spec] of Object.entries(defaultSmokes.MAPS)) {
    for (const [site, spots] of Object.entries(spec.sites)) {
      const scene = { name: `${spec.name} — ${site} Site Rush`, doc: JSON.stringify({ environment: { map: mapId } }) };
      const out = defaultSmokes.apply(scene, { [mapId]: true });
      assert.notEqual(out, scene, `${mapId} ${site}`);
      const doc = JSON.parse(out.doc);
      assert.deepEqual(doc.props.map((p) => ({ x: p.position.x, y: p.position.y, z: p.position.z })), spots.map(([, x, y, z]) => ({ x, y, z })), `${mapId} ${site}`);
      for (const p of doc.props) {
        assert.equal(p.kind, "smoke");
        assert.equal(p.agent, "omen");
        assert.equal(p.at, 0);
        assert.equal(p.life, 1800);
      }
      assert.equal(new Set(doc.props.map((p) => p.id)).size, doc.props.length, `${mapId} ${site}`);
      assert.equal(JSON.parse(scene.doc).props, undefined, `${mapId} ${site}: input scene changed`);
    }
  }
});

test("keeps other props and leaves switched-off maps and own smokes alone", () => {
  const other = { name: "Ascent — A Site Rush", doc: JSON.stringify({ environment: { map: "ascent" }, props: [{ kind: "flash", id: "flash-1", position: { x: 1, y: 2, z: 3 } }] }) };
  const added = JSON.parse(defaultSmokes.apply(other, { ascent: true }).doc);
  assert.equal(added.props[0].id, "flash-1");
  assert.equal(added.props.length, 3, "1 flash + Ascent A's 2 smokes");
  assert.deepEqual(added.props.slice(1).map((p) => p.kind), ["smoke", "smoke"]);
  assert.equal(JSON.parse(other.doc).props.length, 1, "input scene changed");

  const own = { name: "Ascent — A Site Rush", doc: JSON.stringify({ environment: { map: "ascent" }, props: [{ kind: "smoke", id: "mine", position: { x: 1, y: 2, z: 3 }, agent: "viper" }] }) };
  assert.equal(defaultSmokes.apply(own, { ascent: true }), own);

  const bind = { name: "Bind — A Site Rush", doc: JSON.stringify({ environment: { map: "duality" } }) };
  assert.equal(defaultSmokes.apply(bind, { ascent: true }), bind);
  assert.equal(defaultSmokes.apply(bind, {}), bind);

  const plain = { name: "No map", doc: JSON.stringify({}) };
  assert.equal(defaultSmokes.apply(plain, { ascent: true }), plain);
});
