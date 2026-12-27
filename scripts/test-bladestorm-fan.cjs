// bladestorm-fan-v1: patch wiring, bundle route parity and the burst fan formula.
// Run: node --test scripts/test-bladestorm-fan.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const routes = ['app/site/next/js/CnrSARj_.js', 'app/site/_assets/r20261021-1/next/js/CnrSARj_.js'];
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const { patchSource, MARKER, FAN_DEG, HELPER } = require('../tools/patch-bladestorm-fan.cjs');

const CONE_DIRECTION = '__aimBA?(V===0?(QA>0&&!O?x8(j,QA,sg):j):x8(__aimBD,gA,sg)):z?k8(j,gA,wA,z.angle01,z.radius01):B?R8(j,gA,wA,sg):x8(j,gA,sg),';
const OLD_DIRECTION = 'y=' + CONE_DIRECTION;
const NEW_DIRECTION = `y=n.bsActive===1&&n.bsBurst?__aimBladeFan(n.yaw,n.pitch,${FAN_DEG},sg.next()):` + CONE_DIRECTION;
const count = (text, part) => text.split(part).length - 1;

test('patch tool changes the burst spread and direction once', () => {
  const base = 'gA=n.bsActive===1?(n.bsBurst?6:0):__aimBA?0:0,FA=1;' + OLD_DIRECTION + '$=[];';
  const first = patchSource(base);
  assert.equal(first.changed, true);
  assert.equal(count(first.source, 'n.bsBurst?3:0'), 1);
  assert.equal(count(first.source, 'n.bsBurst?6:0'), 0);
  assert.equal(count(first.source, NEW_DIRECTION), 1);
  assert.ok(first.source.endsWith(HELPER));
  const again = patchSource(first.source);
  assert.equal(again.changed, false);
  assert.equal(again.source, first.source);
});

test('patch tool rejects a source without the anchors', () => {
  assert.throws(() => patchSource('const nothing=1;'), /anchor not found/);
});

test('both bundle routes are patched, identical and parse as a module', () => {
  const [a, b] = routes.map(read);
  assert.equal(a, b);
  assert.ok(a.includes(MARKER));
  assert.equal(count(a, 'n.bsBurst?6:0'), 0);
  assert.equal(count(a, 'n.bsBurst?3:0'), 1);
  assert.equal(count(a, NEW_DIRECTION), 1);
  assert.equal(count(a, 'function __aimBladeFan('), 1);
  assert.equal(patchSource(a).changed, false);
  const tmp = path.join(os.tmpdir(), 'bs-fan-check-' + process.pid + '.mjs');
  fs.writeFileSync(tmp, a);
  try {
    const res = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

// The fan helper appended to the bundle, driven with a uniform grid of offsets (u in [0, 1]).
function loadFan(source) {
  const at = source.indexOf('function __aimBladeFan(');
  assert.ok(at >= 0, 'helper present');
  const start = source.indexOf('{', at) + 1;
  const end = source.lastIndexOf('}');
  return new Function('yaw', 'pitch', 'deg', 'u', source.slice(start, end));
}

const DEG = Math.PI / 180;
const HEAD_RADIUS = 0.14; // head radius implied by the table
const TABLE = [[5, 0.554], [10, 0.242], [20, 0.126], [30, 0.086], [50, 0.060]];

function basis(yaw, pitch) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return {
    forward: [-sy * cp, sp, -cy * cp],
    right: [cy, 0, -sy],
    up: [sy * sp, cp, cy * sp]
  };
}

function hitRate(fan, distance, pitch, steps = 4000) {
  const { forward } = basis(0, pitch);
  const center = forward.map(v => v * distance);
  let hits = 0;
  for (let k = 0; k < steps; k += 1) {
    const dir = fan(0, pitch, FAN_DEG, (k + 0.5) / steps);
    const along = dir.x * center[0] + dir.y * center[1] + dir.z * center[2];
    const dx = center[0] - along * dir.x, dy = center[1] - along * dir.y, dz = center[2] - along * dir.z;
    if (Math.hypot(dx, dy, dz) <= HEAD_RADIUS) hits += 1;
  }
  return hits / steps;
}

test('burst fan matches the headshot table at 5 to 50 m', () => {
  const fan = loadFan(read(routes[0]));
  for (const [distance, expected] of TABLE) {
    const predicted = hitRate(fan, distance, 0);
    assert.ok(Math.abs(predicted - expected) < 0.03,
      `${distance} m: ${(predicted * 100).toFixed(1)}% vs ${(expected * 100).toFixed(1)}%`);
  }
});

test('burst fan is horizontal in view space and independent of pitch', () => {
  const fan = loadFan(read(routes[0]));
  const pitch = 25 * DEG;
  const { up } = basis(0.7, pitch);
  for (let k = 0; k <= 40; k += 1) {
    const dir = fan(0.7, pitch, FAN_DEG, k / 40);
    const vertical = dir.x * up[0] + dir.y * up[1] + dir.z * up[2];
    assert.ok(Math.abs(vertical) < 1e-12, 'no vertical offset');
    assert.ok(Math.abs(Math.hypot(dir.x, dir.y, dir.z) - 1) < 1e-12, 'unit direction');
  }
  const flat = hitRate(fan, 10, 0), raised = hitRate(fan, 10, pitch);
  assert.ok(Math.abs(flat - raised) < 1e-9, `${flat} != ${raised}`);
  assert.ok(Math.abs(flat - 0.267) < 0.01, '10 m hit rate near 26.7%');
});
