// bladestorm-cone-v2: patch wiring, bundle route parity and the burst round cone spread.
// Run: node --test scripts/test-bladestorm-cone.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const routes = ['app/site/next/js/CnrSARj_.js', 'app/site/_assets/r20261021-1/next/js/CnrSARj_.js'];
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const { patchSource, MARKER, CONE_DEG, CONE_DIRECTION } = require('../tools/patch-bladestorm-cone.cjs');
const count = (text, part) => text.split(part).length - 1;

const SUFFIX = `/* ${MARKER} */\n`;
const BASE = 'gA=n.bsActive===1?(n.bsBurst?6:0):__aimBA?0:0,FA=1;' + CONE_DIRECTION + '$=[];\n';
const FAN_HELPER = '\n/* bladestorm-fan-v1 */function __aimBladeFan(yaw,pitch,deg,u){return {x:0,y:0,z:0};}\n';
const FAN_SOURCE = BASE.replace('n.bsBurst?6:0', 'n.bsBurst?3:0')
  .replace(CONE_DIRECTION, 'y=n.bsActive===1&&n.bsBurst?__aimBladeFan(n.yaw,n.pitch,3,sg.next()):' + CONE_DIRECTION.slice(2))
  + FAN_HELPER;

test('patch tool sets the burst cone spread once and keeps the shared cone call', () => {
  const first = patchSource(BASE);
  assert.equal(first.changed, true);
  assert.ok(first.source.endsWith(SUFFIX));
  assert.ok(!first.source.includes('bladestorm-fan-v1'));
  assert.equal(count(first.source, 'n.bsBurst?1.7:0'), 1);
  assert.equal(count(first.source, 'n.bsBurst?6:0'), 0);
  assert.equal(count(first.source, CONE_DIRECTION), 1);
  assert.equal(count(first.source, '__aimBladeFan'), 0);
  const again = patchSource(first.source);
  assert.equal(again.changed, false);
  assert.equal(again.source, first.source);
});

test('patch tool reverts a bladestorm-fan-v1 source to the same result', () => {
  const fixed = patchSource(FAN_SOURCE);
  assert.equal(fixed.changed, true);
  assert.equal(fixed.source, patchSource(BASE).source);
  const again = patchSource(fixed.source);
  assert.equal(again.changed, false);
});

test('patch tool rejects a source without the anchors', () => {
  assert.throws(() => patchSource('const nothing=1;'), /anchor not found/);
});

test('both bundle routes are patched, identical and parse as a module', () => {
  const [a, b] = routes.map(read);
  assert.equal(a, b);
  assert.ok(a.endsWith(SUFFIX));
  assert.ok(a.startsWith('import{') || a.startsWith('import {'), 'bundle starts with an import');
  assert.equal(count(a, 'n.bsBurst?6:0'), 0);
  assert.equal(count(a, 'n.bsBurst?3:0'), 0);
  assert.equal(count(a, 'n.bsBurst?1.7:0'), 1);
  assert.equal(count(a, CONE_DIRECTION), 1);
  assert.equal(count(a, '__aimBladeFan'), 0);
  assert.equal(count(a, 'bladestorm-fan-v1'), 0);
  assert.equal(patchSource(a).changed, false);
  const tmp = path.join(os.tmpdir(), 'bs-cone-check-' + process.pid + '.mjs');
  fs.writeFileSync(tmp, a);
  try {
    const res = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

// Mirror of the shared round cone x8 (export k5 in BiMsX6Xn.js): the view direction plus a uniform
// disc offset in tangent space, radius CONE_DEG degrees; rng.next() gives u then v.
const DEG = Math.PI / 180;
const HEAD_RADIUS = 0.14; // head radius implied by the table
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = p => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; };

function coneDir(dir, halfDeg, u, v) {
  const ax = Math.abs(dir[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  const o = unit(cross(dir, ax)), c = unit(cross(dir, o));
  const r = halfDeg * DEG * Math.sqrt(u), s = v * 2 * Math.PI, t = Math.tan(r);
  return unit([0, 1, 2].map(i => dir[i] + o[i] * Math.cos(s) * t + c[i] * Math.sin(s) * t));
}

function hitRate(distance, pitch) {
  const f = [0, Math.sin(pitch), -Math.cos(pitch)];
  const target = f.map(x => x * distance);
  const N = 96, M = 144;
  let hits = 0, total = 0;
  for (let i = 0; i < N; i += 1) {
    for (let j = 0; j < M; j += 1) {
      const d = coneDir(f, CONE_DEG, (i + 0.5) / N, (j + 0.5) / M);
      const along = d[0] * target[0] + d[1] * target[1] + d[2] * target[2];
      const dx = target[0] - along * d[0], dy = target[1] - along * d[1], dz = target[2] - along * d[2];
      total += 1;
      if (Math.hypot(dx, dy, dz) <= HEAD_RADIUS) hits += 1;
    }
  }
  return hits / total;
}

test('burst cone 1.7 deg hit rates match the disc formula from 5 to 50 m', () => {
  const expected = [[5, 0.890], [10, 0.222], [20, 0.056], [30, 0.025], [50, 0.009]];
  for (const [distance, rate] of expected) {
    const analytic = Math.min(1, (Math.atan(HEAD_RADIUS / distance) / DEG / CONE_DEG) ** 2);
    assert.ok(Math.abs(analytic - rate) < 0.002, `${distance} m formula ${analytic.toFixed(4)}`);
    const predicted = hitRate(distance, 0);
    assert.ok(Math.abs(predicted - analytic) < 0.01, `${distance} m: ${(predicted * 100).toFixed(1)}% vs ${(analytic * 100).toFixed(1)}%`);
  }
});

test('burst cone scatters equally up, down, left and right and does not depend on pitch', () => {
  const f = [0, 0, -1];
  let sx = 0, sy = 0, sx2 = 0, sy2 = 0, n = 0;
  for (let i = 0; i < 60; i += 1) {
    for (let j = 0; j < 60; j += 1) {
      const d = coneDir(f, CONE_DEG, (i + 0.5) / 60, (j + 0.5) / 60);
      const ox = d[0] / -d[2], oy = d[1] / -d[2];
      sx += ox; sy += oy; sx2 += ox * ox; sy2 += oy * oy; n += 1;
    }
  }
  assert.ok(Math.abs(sx / n) < 1e-3 && Math.abs(sy / n) < 1e-3, 'centered on the crosshair');
  assert.ok(Math.abs(sx2 - sy2) / sx2 < 0.02, `horizontal ${sx2 / n} vs vertical ${sy2 / n}`);
  assert.ok(Math.sqrt(sy2 / n) > 0.01, 'vertical spread is present');
  const flat = hitRate(10, 0), raised = hitRate(10, 25 * DEG);
  assert.ok(Math.abs(flat - raised) < 1e-9, `${flat} != ${raised}`);
});
