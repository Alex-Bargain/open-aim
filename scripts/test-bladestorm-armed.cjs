// jett-bladestorm-armed-v1: patch wiring, bundle route parity and module import checks.
// Run: node --test scripts/test-bladestorm-armed.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const routes = ['app/site/next/js/DXHU7cEs.js', 'app/site/_assets/r20261021-1/next/js/DXHU7cEs.js'];
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const { patchSource, MARKER } = require('../tools/patch-bladestorm-armed.cjs');

test('patch tool adds import, creation, update and dispose hooks once', () => {
  const base = 'const __aimChampionsBladeVfx=__aimCreateChampionsBladeVfx(J,af);\n' +
    "'update'(bz){__aimChampionsBladeVfx?.update(bz,ah.visible&&aW===0),legionGlow?.update(bz,ah.visible&&aW===0);}\n" +
    "'dispose'(){__aimChampionsBladeVfx?.dispose();legionGlow?.dispose();}\n";
  const first = patchSource(base);
  assert.equal(first.changed, true);
  assert.ok(first.source.startsWith(`/* ${MARKER} */import{createBladeStormArmed as __aimCreateBladeStormArmed}from"/aim-viewmodel/jett-bladestorm-armed.mjs";`));
  assert.equal(first.source.split('__aimCreateBladeStormArmed({scene:R,camera:a0,arms:a9,armsMesh:ab,gunMesh:af,manifest:J})').length - 1, 1);
  assert.equal(first.source.split('__aimBladeArmed?.update(bz,bD,bG,ah.visible&&aW===0&&!bz.hidden),').length - 1, 1);
  assert.equal(first.source.split('__aimBladeArmed?.dispose();').length - 1, 1);
  const again = patchSource(first.source);
  assert.equal(again.changed, false);
  assert.equal(again.source, first.source);
});

test('patch tool rejects a source without the anchors', () => {
  assert.throws(() => patchSource('const nothing=1;'), /anchor not found/);
});

test('both bundle routes are patched and identical', () => {
  const [a, b] = routes.map(read);
  assert.equal(a, b);
  assert.ok(a.includes(MARKER));
  assert.ok(a.includes('const __aimBladeArmed=J.skin?.id===\'bladestorm\'?__aimCreateBladeStormArmed('));
  assert.ok(a.includes('__aimBladeArmed?.update(bz,bD,bG,ah.visible&&aW===0&&!bz.hidden),'));
  assert.ok(a.includes('__aimBladeArmed?.dispose();'));
  const checked = patchSource(a);
  assert.equal(checked.changed, false, 'bundle is already patched');
});

test('armed Blade Storm module imports only names the vendor three build exports', () => {
  const src = read('app/site/aim-viewmodel/jett-bladestorm-armed.mjs');
  const importMatch = src.match(/import\s*\{([^}]+)\}\s*from\s*'\/studio\/vendor\/three\.module\.js'/);
  assert.ok(importMatch, 'three import found');
  const names = importMatch[1].split(',').map(s => s.trim()).filter(Boolean);
  const vendor = read('app/studio/vendor/three.module.js');
  const exported = new Set();
  for (const block of vendor.match(/export\s*\{([^}]*)\}/g) || []) {
    for (const part of block.slice(8, -1).split(',')) {
      const alias = part.trim().match(/as\s+(\w+)$/);
      if (alias) exported.add(alias[1]); else if (part.trim()) exported.add(part.trim().split(/\s+/)[0]);
    }
  }
  for (const name of names) assert.ok(exported.has(name), `three exports ${name}`);
  assert.match(src, /export function createBladeStormArmed\(/);
  assert.ok(src.includes('premultipliedAlpha: true'), 'additive layers add colour without touching destination alpha');
  for (const alpha of ['1.0', '0.0']) {
    if (alpha === '1.0') assert.ok(!src.includes('gl_FragColor=vec4(col*uFade,1.0)'), 'additive shaders keep alpha 0');
  }
});
