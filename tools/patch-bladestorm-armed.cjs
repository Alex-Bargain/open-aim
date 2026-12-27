#!/usr/bin/env node
// jett-bladestorm-armed-v1: wire the armed Blade Storm first-person effect (aim-viewmodel/jett-bladestorm-armed.mjs)
// into the browser viewmodel runtime. Patches both bundle routes and keeps them byte-identical.
//   node tools/patch-bladestorm-armed.cjs          apply (idempotent)
//   node tools/patch-bladestorm-armed.cjs --check  verify only, no write
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const routes = ['app/site/next/js/DXHU7cEs.js', 'app/site/_assets/r20261021-1/next/js/DXHU7cEs.js'];
const MARKER = 'jett-bladestorm-armed-v1';
const IMPORT = `/* ${MARKER} */import{createBladeStormArmed as __aimCreateBladeStormArmed}from"/aim-viewmodel/jett-bladestorm-armed.mjs";\n`;
const ANCHORS = [
  ['const __aimChampionsBladeVfx=__aimCreateChampionsBladeVfx(J,af);',
    "const __aimBladeArmed=J.skin?.id==='bladestorm'?__aimCreateBladeStormArmed({scene:R,camera:a0,arms:a9,armsMesh:ab,gunMesh:af,manifest:J}):null;"],
  ['__aimChampionsBladeVfx?.update(bz,ah.visible&&aW===0),',
    '__aimBladeArmed?.update(bz,bD,bG,ah.visible&&aW===0&&!bz.hidden),'],
  ['__aimChampionsBladeVfx?.dispose();',
    '__aimBladeArmed?.dispose();']
];

function patchSource(source) {
  if (source.includes(MARKER)) return { source, changed: false };
  let out = IMPORT + source;
  for (const [anchor, insert] of ANCHORS) {
    const first = out.indexOf(anchor);
    if (first < 0) throw new Error('anchor not found: ' + anchor);
    if (out.indexOf(anchor, first + 1) >= 0) throw new Error('anchor not unique: ' + anchor);
    const at = first + anchor.length;
    out = out.slice(0, at) + insert + out.slice(at);
  }
  return { source: out, changed: true };
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const outputs = [];
  for (const route of routes) {
    const file = path.join(root, route);
    const before = fs.readFileSync(file, 'utf8');
    const { source, changed } = patchSource(before);
    if (changed && checkOnly) throw new Error(route + ' is not patched');
    if (changed && !checkOnly) fs.writeFileSync(file, source);
    outputs.push(source);
    console.log((changed ? (checkOnly ? 'needs patch ' : 'patched ') : 'ok ') + route);
  }
  if (outputs[0] !== outputs[1]) throw new Error('bundle routes differ after patching');
  console.log('routes identical, ' + MARKER + ' present');
}

if (require.main === module) main();
module.exports = { patchSource, MARKER, ANCHORS };
