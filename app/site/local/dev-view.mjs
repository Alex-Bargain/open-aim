// dev-view-v1 (26 Dec 2026): dev camera and frozen round clock from URL parameters. For browser checks (smoke,
// bot, callout, route) and for a Studio preview: put the camera anywhere and hold the round clock still, without
// editing the drill or its scene file.
//   devpos=x,y,z     camera eye point in metres, world position (no collision; the player stays at the spawn)
//   devyaw=<deg>     view angle in degrees: 0 looks along -Z, 90 toward -X, 180 along +Z, 270 toward +X
//   devpitch=<deg>   look up (+) or down (-) in degrees, clamped to ±89.9 (the game's pitch limit)
//   devtime=<sec>    freeze the round clock at this many seconds left; `devtime` with no number freezes it at
//                    the round's full time. The round does not end on time while frozen; bots keep playing.
// Example: /aim?pw=<code>&devpos=48.2,6.75,-64&devyaw=300&devpitch=-6&devtime=30
// The camera is render-only: movement, shots, bots and scoring still use the player at the drill spawn.
// CnrSARj_.js (devCamera) and OkAdunfX.js (devClock) call these; tools/patch-dev-view.cjs adds the calls.
const DEG = Math.PI / 180;
const MAX_PITCH = 89.9;
const MAX_TIME = 3600; // seconds; a longer freeze value is clamped to this
const KEYS = ['devpos', 'devyaw', 'devpitch', 'devtime'];
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
const finite = (text) => NUMBER.test(text) && Number.isFinite(Number(text));

// Parses a URL query string. Returns null when it has none of the four parameters; otherwise:
//   { pos: [x, y, z] | null, yaw: radians | null, pitch: radians | null, freeze: boolean,
//     time: seconds | null, errors: [text] }
// null yaw or pitch = follow the player's own value; null time = the round's full time.
export function parseDevView(search) {
  const query = new URLSearchParams(String(search || ''));
  if (!KEYS.some((key) => query.has(key))) return null;
  const errors = [];
  const number = (key) => {
    const text = (query.get(key) || '').trim();
    if (!text) return null;
    if (!finite(text)) { errors.push(`${key}=${JSON.stringify(text)} is not a number; ignored`); return null; }
    return Number(text);
  };
  let pos = null;
  if (query.has('devpos')) {
    const text = (query.get('devpos') || '').trim();
    const parts = text.split(',').map((part) => part.trim());
    if (parts.length === 3 && parts.every(finite)) pos = parts.map(Number);
    else if (text) errors.push(`devpos=${JSON.stringify(text)} is not x,y,z in metres; ignored`);
  }
  const yaw = number('devyaw');
  const pitch = number('devpitch');
  let time = null;
  const freeze = query.has('devtime');
  if (freeze) {
    const seconds = number('devtime');
    if (seconds !== null) time = Math.max(0, Math.min(MAX_TIME, seconds));
  }
  for (const key of query.keys()) if (key.startsWith('dev') && !KEYS.includes(key)) errors.push(`unknown parameter ${key}; ignored`);
  return {
    pos,
    yaw: yaw === null ? null : (((yaw % 360) + 360) % 360) * DEG,
    pitch: pitch === null ? null : Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch)) * DEG,
    freeze,
    time,
    errors,
  };
}

// The page's own URL decides. In a worker or in Node there is no page URL, so the dev view stays off.
const pageView = (() => {
  let search = '';
  try { if (typeof location !== 'undefined' && location) search = location.search || ''; } catch { /* no location: no dev view */ }
  const view = parseDevView(search);
  if (view && view.errors.length && typeof console !== 'undefined') console.warn('openVaim dev view:', view.errors.join('; '));
  return view;
})();

// Fixed camera pose from the URL (devpos / devyaw / devpitch), or null when the URL sets none of them.
export const devCamera = () => (pageView && (pageView.pos || pageView.yaw !== null || pageView.pitch !== null) ? pageView : null);
// Frozen round clock from the URL (devtime; time = seconds left, null = the round's full time), or null.
export const devClock = () => (pageView && pageView.freeze ? pageView : null);
// Parsed values of this page, for a browser console or a check to read (not an input).
if (typeof globalThis !== 'undefined') globalThis.__aimDevView = pageView;
