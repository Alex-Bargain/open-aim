#!/usr/bin/env node
// bladestorm-cone-v2: Blade Storm right-click (burst) spread is a uniform round cone of 1.7 degrees.
// Every burst knife uses the shared round cone x8(j, gA, sg) (export k5 in BiMsX6Xn.js): the view
// direction plus a uniform disc offset in tangent space, same as every other weapon. Only the
// spread size changes: 6 -> 1.7 degrees (half-angle). With head radius 0.14 m that gives about
// 89.0 / 22.2 / 5.6 / 2.5 / 0.9% at 5 / 10 / 20 / 30 / 50 m. Left click (0 degrees) is unchanged.
// Also undoes bladestorm-fan-v1 (horizontal fan helper + burst direction override) if present.
// The marker comment is appended at the end of the file so other patches keep the file start.
// Patches both bundle routes and keeps them byte-identical.
//   node tools/patch-bladestorm-cone.cjs          apply (idempotent)
//   node tools/patch-bladestorm-cone.cjs --check  verify only, no write
//   require(...).transform(name, source)         patched text for one file
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const routes = ['app/site/next/js/CnrSARj_.js', 'app/site/_assets/r20261021-1/next/js/CnrSARj_.js'];
const MARKER = 'bladestorm-cone-v2';
const CONE_DEG = 1.7;
const SPREAD = ['n.bsBurst?6:0', `n.bsBurst?${CONE_DEG}:0`];
const CONE_DIRECTION = 'y=__aimBA?(V===0?(QA>0&&!O?x8(j,QA,sg):j):x8(__aimBD,gA,sg)):z?k8(j,gA,wA,z.angle01,z.radius01):B?R8(j,gA,wA,sg):x8(j,gA,sg),';
const FAN_DIRECTION = 'y=n.bsActive===1&&n.bsBurst?__aimBladeFan(n.yaw,n.pitch,3,sg.next()):' + CONE_DIRECTION.slice(2);
const FAN_SPREAD = ['n.bsBurst?3:0', 'n.bsBurst?6:0'];
const FAN_MARK = '\n/* bladestorm-fan-v1 */function __aimBladeFan(';
const SUFFIX = `/* ${MARKER} */\n`;

function replaceOnce(text, before, after) {
  const first = text.indexOf(before);
  if (first < 0) throw new Error('anchor not found: ' + before);
  if (text.indexOf(before, first + 1) >= 0) throw new Error('anchor not unique: ' + before);
  return text.slice(0, first) + after + text.slice(first + before.length);
}

function patchSource(source) {
  if (source.includes(MARKER) && source.endsWith(SUFFIX)) return { source, changed: false };
  let out = source;
  if (out.startsWith(SUFFIX)) out = out.slice(SUFFIX.length);
  else if (out.endsWith(SUFFIX)) out = out.slice(0, -SUFFIX.length);
  if (out.includes(FAN_MARK)) {
    const at = out.indexOf(FAN_MARK);
    const end = out.indexOf('\n', at + 1);
    out = out.slice(0, at) + (end >= 0 ? out.slice(end + 1) : '');
    out = replaceOnce(out, FAN_SPREAD[0], FAN_SPREAD[1]);
    out = replaceOnce(out, FAN_DIRECTION, CONE_DIRECTION);
  }
  if (!out.includes(SPREAD[1])) out = replaceOnce(out, SPREAD[0], SPREAD[1]);
  else if (out.includes(SPREAD[0])) throw new Error('anchor not unique: ' + SPREAD[0]);
  out += SUFFIX;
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
module.exports = { patchSource, transform, MARKER, CONE_DEG, SPREAD, CONE_DIRECTION };
