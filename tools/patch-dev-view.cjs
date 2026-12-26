// dev-view-v1 (26 Dec 2026): dev camera and frozen round clock from URL parameters (app/site/local/dev-view.mjs).
// CnrSARj_.js: the actor renderer (Uf.apply) places the camera from the player pose each frame; when devpos,
// devyaw or devpitch is set, it uses those values instead (render only: the player, shots and bots stay at the
// spawn). OkAdunfX.js: the render loop ends the round when the clock runs out (de.elapsed - G >= duration); when
// devtime is set that check is off, the HUD time (secondsLeft in ya) holds the frozen value, and the duration
// watcher in the game wrapper (We(r,G=>{u.value=G})) keeps the Vue-facing HUD time at that value too.
//   node tools/patch-dev-view.cjs        patches both copies of CnrSARj_.js and OkAdunfX.js
//   require(...).transform(name, source) patched text for one file
const fs = require('fs'), path = require('path');

const EDITS = {
  'CnrSARj_.js': [
    ['if(g.rotation.set(p.pitch,p.yaw,0,"YXZ"),o.length>0){',
      '/* dev-view-v1: fixed camera pose for checks and previews (pos = eye point, yaw/pitch in radians) */' +
      'const __aimDevCam=__aimDevCamera();if(__aimDevCam){__aimDevCam.pos&&g.position.set(__aimDevCam.pos[0],__aimDevCam.pos[1],__aimDevCam.pos[2]);' +
      'g.rotation.set(__aimDevCam.pitch??p.pitch,__aimDevCam.yaw??p.yaw,0,"YXZ")}else g.rotation.set(p.pitch,p.yaw,0,"YXZ");if(o.length>0){'],
  ],
  'OkAdunfX.js': [
    ['(t.timerPaused?.current||globalThis.__aimHoldDotWait)&&(G+=ve);const ju=de.elapsed-G>=t.duration.current;',
      '(t.timerPaused?.current||globalThis.__aimHoldDotWait)&&(G+=ve);/* dev-view-v1: frozen round clock */' +
      'const __aimDevFrozen=__aimDevClock(),ju=__aimDevFrozen?!1:de.elapsed-G>=t.duration.current;'],
    ['secondsLeft:Math.max(0,Math.ceil(t.duration.current-(F.duration-G))),',
      '/* dev-view-v1 */secondsLeft:(__aimDevClock()?Math.max(0,Math.ceil(__aimDevClock().time??t.duration.current)):' +
      'Math.max(0,Math.ceil(t.duration.current-(F.duration-G)))),'],
    ['We(r,G=>{u.value=G}),We(e.displaySettings,',
      'We(r,G=>{/* dev-view-v1: the HUD time holds the frozen value when the drill duration arrives */' +
      'u.value=__aimDevClock()?Math.max(0,Math.ceil(__aimDevClock().time??G)):G}),We(e.displaySettings,'],
  ],
};
const PREFIX = {
  'CnrSARj_.js': "import {devCamera as __aimDevCamera} from '/local/dev-view.mjs';\n",
  'OkAdunfX.js': "import {devClock as __aimDevClock} from '/local/dev-view.mjs';\n",
};
const SUFFIX = { 'CnrSARj_.js': '', 'OkAdunfX.js': '' };

function transform(name, src) {
  if (src.includes('dev-view-v1') || src.includes("from '/local/dev-view.mjs'")) return src;
  for (const [a, b] of EDITS[name]) {
    const n = src.split(a).length - 1;
    if (n !== 1) throw new Error(`${name}: expected 1 match, got ${n}: ${a.slice(0, 80)}`);
    src = src.replace(a, () => b);
  }
  return PREFIX[name] + src + SUFFIX[name];
}
module.exports = { transform, EDITS, PREFIX };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  for (const dir of ['app/site/next/js', 'app/site/_assets/r20261021-1/next/js']) {
    for (const name of Object.keys(EDITS)) {
      const p = path.join(root, dir, name);
      fs.writeFileSync(p, transform(name, fs.readFileSync(p, 'utf8')));
      console.log('patched', path.join(dir, name));
    }
  }
}
