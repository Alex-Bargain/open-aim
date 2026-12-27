#!/usr/bin/env node
// bladestorm-fan-v1: Blade Storm right-click (burst) spread becomes a flat horizontal fan.
// Fit to the measured single-knife headshot table (5 m 55.4%, 10 m 24.2%, 20 m 12.6%, 30 m 8.6%,
// 50 m 6.0%, head radius 0.14 m): one fixed round cone falls off as 1/d^2 and cannot match it,
// while a uniform yaw-only fan of +-3.0 degrees predicts 53.5 / 26.7 / 13.4 / 8.9 / 5.3%.
// Edits the player shot in CnrSARj_.js: burst spreadDeg 6 -> 3, and each burst knife gets
// __aimBladeFan(yaw, pitch, 3, rng): the view direction plus a uniform horizontal offset in
// [-3, +3] degrees along the view's right vector (tan(offset), normalized), no vertical offset.
// Left click (0 degrees) and every other weapon stay on the shared round cone x8/k8/R8.
// Patches both bundle routes and keeps them byte-identical.
//   node tools/patch-bladestorm-fan.cjs          apply (idempotent)
//   node tools/patch-bladestorm-fan.cjs --check  verify only, no write
//   require(...).transform(name, source)         patched text for one file
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const routes = ['app/site/next/js/CnrSARj_.js', 'app/site/_assets/r20261021-1/next/js/CnrSARj_.js'];
const MARKER = 'bladestorm-fan-v1';
const FAN_DEG = 3;
const SPREAD = ['n.bsBurst?6:0', 'n.bsBurst?3:0'];
const DIRECTION = [
  'y=__aimBA?(V===0?(QA>0&&!O?x8(j,QA,sg):j):x8(__aimBD,gA,sg)):z?k8(j,gA,wA,z.angle01,z.radius01):B?R8(j,gA,wA,sg):x8(j,gA,sg),',
  `y=n.bsActive===1&&n.bsBurst?__aimBladeFan(n.yaw,n.pitch,${FAN_DEG},sg.next()):__aimBA?(V===0?(QA>0&&!O?x8(j,QA,sg):j):x8(__aimBD,gA,sg)):z?k8(j,gA,wA,z.angle01,z.radius01):B?R8(j,gA,wA,sg):x8(j,gA,sg),`
];
const HELPER = `\n/* ${MARKER} */function __aimBladeFan(yaw,pitch,deg,u){const t=Math.tan((u*2-1)*deg*Math.PI/180),sy=Math.sin(yaw),cy=Math.cos(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),x=-sy*cp+cy*t,y=sp,z=-cy*cp-sy*t,l=Math.hypot(x,y,z)||1;return{x:x/l,y:y/l,z:z/l};}\n`;

function patchSource(source) {
  if (source.includes(MARKER)) return { source, changed: false };
  let out = source;
  for (const [before, after] of [SPREAD, DIRECTION]) {
    const first = out.indexOf(before);
    if (first < 0) throw new Error('anchor not found: ' + before);
    if (out.indexOf(before, first + 1) >= 0) throw new Error('anchor not unique: ' + before);
    out = out.slice(0, first) + after + out.slice(first + before.length);
  }
  out += HELPER;
  return { source: out, changed: true };
}

function transform(name, source) {
  if (name !== 'CnrSARj_.js') throw new Error(MARKER + ' only patches CnrSARj_.js');
  return patchSource(source).source;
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
module.exports = { patchSource, transform, MARKER, FAN_DEG, HELPER };
