// jett-bladestorm-armed-v2: armed Blade Storm first-person look for the browser viewmodel.
// Tuned against the reference sequence (idle hover -> equip vortex ring -> dissolve -> idle hover):
//  - Idle (knives armed): the pack's five kunai float at the screen edges (two left, two right, tips
//    pointing inward), each with a cyan-white orb at the hilt and a wispy wind trail streaming
//    outward; the forearms carry a soft cyan sheen.
//  - Equip: one bright vortex ring forms at the raised right hand (white-hot rim, cyan halo, fast
//    five-arm pinwheel swirl on its right half) while the kunai fly in and spin on its rim; the left
//    forearm shows a bright cyan band with a thin wind line to the ring. The ring then dissolves into
//    grey smoke and the kunai fly out to the idle positions.
// The real knife meshes of the pack stay visible and are re-posed in view space through their
// skeleton bones (PCA basis per knife: long axis, width, blade normal). Visual only: reads bones,
// the viewmodel camera and state; it never changes gameplay state.
import {
  AdditiveBlending, BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, LinearFilter, Matrix4, Mesh,
  NormalBlending, PlaneGeometry, Quaternion, RepeatWrapping, ShaderMaterial, Sprite, SpriteMaterial, TextureLoader, Vector3
} from '/studio/vendor/three.module.js';

const TAU = Math.PI * 2;
const KNIFE_COUNT = 5;
const IDLE_DEPTH = 0.80; // metres in front of the camera
const RING_RADIUS = 0.112; // metres: vortex ring radius at the right hand
const RING_SPIN = 10.5; // rad/s: kunai orbit speed on the ring
const IDLE_KNIFE_SCALE = 0.66; // pack kunai bone scale in idle (about 0.24 m long, matching the reference)
const RING_KNIFE_SCALE = 0.40;
const RING_ORBIT = 0.64; // kunai orbit radius on the ring, in ring radii
const FALLBACK_KNIFE_LEN = 0.24;
const WIND_URL = '/aim-tracers/bladestorm-wind.png';
const TRAIL_SEGMENTS = 18;

// Idle hover slots: NDC anchor of the kunai centre (16:9) and tip direction in view-plane degrees.
// Knife5 is parked below the view so four kunai sit at the screen edges like the reference.
const SLOTS = [
  { ndc: [-0.79, -0.155], deg: -30, phase: 0.0 },
  { ndc: [0.82, -0.13], deg: -165, phase: 1.7 },
  { ndc: [-0.735, -0.435], deg: -22, phase: 3.1 },
  { ndc: [0.76, -0.35], deg: -164, phase: 4.4 },
  { ndc: [0.0, -1.9], deg: 90, phase: 5.6 }
];

const NOISE_GLSL = `
float bsHash(vec2 p){ p=fract(p*vec2(127.1,311.7)); p+=dot(p,p+34.5); return fract(p.x*p.y); }
float bsNoise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(bsHash(i),bsHash(i+vec2(1.0,0.0)),f.x),mix(bsHash(i+vec2(0.0,1.0)),bsHash(i+vec2(1.0,1.0)),f.x),f.y);
}
float bsGauss(float x, float w){ x/=w; return exp(-x*x); }`;

// Vortex ring plane at the right hand: coordinates run -1.5..1.5 ring radii.
const ringVertex = `
varying vec2 vP;
void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

const ringFragment = `
varying vec2 vP;
uniform float uTime, uFade, uSwirl;
const float PI=3.14159265;
${NOISE_GLSL}
void main(){
  vec2 p=vP*3.0;
  float r=length(p);
  float ang=atan(p.y,p.x);
  float sideR=smoothstep(-0.45,0.55,cos(ang-0.20));
  float wob=0.010*sin(ang*5.0+uTime*8.0)+0.007*sin(ang*3.0-uTime*6.0+1.3);
  float rr=r+wob;
  float ring=bsGauss(rr-1.0,0.040);
  float innerArc=bsGauss(rr-0.845,0.024)*(1.0-sideR);
  float halo=bsGauss(rr-1.0,0.19)*0.42+bsGauss(rr,0.62)*0.035;
  float pin=0.0;
  float spin=uTime*19.0;
  for(int i=0;i<5;i++){
    float d=ang-spin-float(i)*1.256637-2.2*(r-0.58);
    d=mod(d+PI,6.2831853)-PI;
    float arm=bsGauss(d,0.31);
    float band=smoothstep(0.10,0.34,r)*(1.0-smoothstep(0.80,0.96,r));
    pin+=arm*band;
  }
  pin=clamp(pin,0.0,1.25)*sideR*uSwirl;
  float flick=0.88+0.12*sin(uTime*15.0+r*5.0);
  float cyan=(halo*0.85+ring*0.42+innerArc*0.42+pin*0.42)*flick;
  float core=ring*1.45+innerArc*0.8+pin*0.92;
  float win=1.0-smoothstep(1.22,1.5,r);
  vec3 col=vec3(0.20,0.78,1.0)*cyan+vec3(0.86,0.98,1.0)*core;
  gl_FragColor=vec4(col*uFade*win,0.0);
}`;

const flatVertex = `
varying vec2 vUv;
void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

// Wind trail / streak ribbon: brightest at the head (vUv.x = 0), wispy noise that scrolls outward.
const trailFragment = `
varying vec2 vUv;
uniform float uTime, uFade, uSeed, uGain;
const float PI=3.14159265;
${NOISE_GLSL}
void main(){
  float x=clamp(vUv.x,0.0,1.0);
  float yc=vUv.y*2.0-1.0;
  float across=exp(-yc*yc*3.2);
  float n1=bsNoise(vec2(x*3.2-uTime*1.9+uSeed*9.0,yc*1.4+uSeed*3.0));
  float n2=bsNoise(vec2(x*7.0-uTime*3.1+uSeed*2.0,yc*2.6+4.0));
  float wisp=0.40+0.90*n1*(0.55+0.45*n2);
  float a=across*wisp*pow(1.0-x,1.25)*smoothstep(0.0,0.05,x);
  vec3 col=mix(vec3(0.26,0.72,1.0),vec3(0.86,0.97,1.0),pow(1.0-x,2.0));
  gl_FragColor=vec4(col*a*uGain*uFade,0.0);
}`;

// Hilt orb: white-hot core, cyan mid glow and soft halo.
const orbVertex = `
varying vec2 vP;
void main(){ vP=position.xy*2.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

const orbFragment = `
varying vec2 vP;
uniform float uFade, uPulse;
${NOISE_GLSL}
void main(){
  float r=length(vP);
  float core=exp(-r*r*26.0);
  float mid=exp(-r*r*7.0)*0.42;
  float halo=exp(-r*r*2.2)*0.10;
  float k=1.0+0.35*uPulse;
  vec3 col=vec3(0.22,0.78,1.0)*(mid+halo)*k+vec3(0.88,0.98,1.0)*core*(1.25+0.5*uPulse);
  gl_FragColor=vec4(col*uFade,0.0);
}`;

// Forearm glow: scrolling cyan veins in idle; a bright ripple cuff near the wrist in equip (uBand = 1).
const armFragment = `
varying vec2 vUv;
uniform float uTime, uFade, uSeed, uBand;
const float PI=3.14159265;
${NOISE_GLSL}
void main(){
  float body=pow(max(sin(PI*clamp(vUv.y,0.0,1.0)),0.0),1.4);
  float ends=smoothstep(0.0,0.16,vUv.x)*(1.0-smoothstep(0.80,1.0,vUv.x));
  vec2 q=vec2(vUv.x*5.2-uTime*0.42,vUv.y*2.2+uSeed);
  float n=bsNoise(q*1.9)*0.62+bsNoise(q*4.1+5.7)*0.38;
  float pulse=0.55+0.45*sin(vUv.x*17.0-uTime*3.2+n*6.0);
  float vein=smoothstep(0.50,0.78,n+0.14*sin(vUv.y*PI));
  float glow=body*ends*(0.14+0.62*vein*(0.6+0.4*pulse));
  vec3 col=vec3(0.10,0.56,1.0)*(0.72+0.50*vein)+vec3(0.58,0.90,1.0)*vein*vein*0.24;
  float band=bsGauss(vUv.x-0.80,0.13)*(0.82+0.30*sin(vUv.x*34.0-uTime*8.0+vUv.y*3.0));
  float a=mix(glow*0.80,band*1.05+glow*0.20,uBand);
  vec3 c=mix(col,vec3(0.34,0.86,1.0)*0.85+vec3(0.80,0.97,1.0)*0.55,uBand*clamp(band,0.0,1.0));
  gl_FragColor=vec4(c*a*uFade,0.0);
}`;

function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
function smoothstep(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function easeOut(x) { const v = 1 - clamp01(x); return 1 - v * v * v; }

function ribbonGeometry(segments) {
  const geometry = new BufferGeometry();
  const positions = new Float32Array((segments + 1) * 6);
  const uvs = new Float32Array((segments + 1) * 4);
  const index = [];
  for (let i = 0; i <= segments; i++) {
    uvs[i * 4] = uvs[i * 4 + 2] = i / segments;
    uvs[i * 4 + 1] = 0; uvs[i * 4 + 3] = 1;
    if (i < segments) { const a = i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.userData.segments = segments;
  return geometry;
}

// Soft round puff for the smoke sprites (white, alpha carries the falloff and the uneven lobes).
function smokeTexture() {
  const n = 128, canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1;
    const r = Math.hypot(u, v);
    let a = Math.max(0, 1 - r); a = a * a * (3 - 2 * a);
    const lobes = 0.62 + 0.24 * Math.sin(u * 5.1 + 1.3 + v * 3.7) * Math.cos(v * 4.3 - u * 2.1 + 0.6)
      + 0.14 * Math.sin(u * 9.7 + v * 8.1 + 2.2);
    a = Math.min(1, Math.max(0, a * lobes * 1.35));
    const i = (y * n + x) * 4;
    image.data[i] = 236; image.data[i + 1] = 246; image.data[i + 2] = 252; image.data[i + 3] = Math.round(255 * a);
  }
  ctx.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function powerVector(c, x, y, z, iterations) {
  let vx = x, vy = y, vz = z;
  for (let k = 0; k < iterations; k++) {
    const nx = c[0] * vx + c[1] * vy + c[2] * vz;
    const ny = c[1] * vx + c[3] * vy + c[4] * vz;
    const nz = c[2] * vx + c[4] * vy + c[5] * vz;
    const l = Math.hypot(nx, ny, nz) || 1;
    vx = nx / l; vy = ny / l; vz = nz / l;
  }
  return [vx, vy, vz];
}

// Rigid frame of one pack kunai in its bone space: l = long axis (pommel -> tip), w = blade width,
// n = blade normal, centre = midpoint of the long extent, lenLocal = long extent in bone units.
function buildKnifeRig(gunMesh) {
  const rig = [];
  const skel = gunMesh?.skeleton, geo = gunMesh?.geometry;
  const pos = geo?.getAttribute?.('position'), skinIndex = geo?.getAttribute?.('skinIndex'), skinWeight = geo?.getAttribute?.('skinWeight');
  const index = geo?.index, groups = geo?.groups || [];
  if (!skel?.bones?.length || !skel.boneInverses?.length || !pos || !skinIndex || !skinWeight || !index) return rig;
  for (let i = 0; i < KNIFE_COUNT; i++) {
    const bone = skel.bones.find(b => b.name === 'Knife' + (i + 1));
    const boneId = bone ? skel.bones.indexOf(bone) : -1;
    const group = groups[i], inv = boneId >= 0 ? skel.boneInverses[boneId]?.elements : null;
    if (!bone || !bone.parent || !group || !inv) { rig.push(null); continue; }
    const pts = [];
    const end = Math.min(index.count, group.start + group.count);
    for (let k = group.start; k < end; k++) {
      const vi = index.getX(k);
      let best = -1, bw = 0;
      for (let s = 0; s < 4; s++) {
        const w = skinWeight.getComponent(vi, s);
        if (w > bw) { bw = w; best = skinIndex.getComponent(vi, s); }
      }
      if (best !== boneId || bw <= 0.05) continue;
      const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
      pts.push(
        inv[0] * x + inv[4] * y + inv[8] * z + inv[12],
        inv[1] * x + inv[5] * y + inv[9] * z + inv[13],
        inv[2] * x + inv[6] * y + inv[10] * z + inv[14]
      );
    }
    const n = pts.length / 3;
    if (n < 24) { rig.push(null); continue; }
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < pts.length; k += 3) { cx += pts[k]; cy += pts[k + 1]; cz += pts[k + 2]; }
    cx /= n; cy /= n; cz /= n;
    let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
    for (let k = 0; k < pts.length; k += 3) {
      const dx = pts[k] - cx, dy = pts[k + 1] - cy, dz = pts[k + 2] - cz;
      xx += dx * dx; xy += dx * dy; xz += dx * dz; yy += dy * dy; yz += dy * dz; zz += dz * dz;
    }
    const cov = [xx / n, xy / n, xz / n, yy / n, yz / n, zz / n];
    const l0 = powerVector(cov, 1, 0.37, 0.19, 56);
    const lam = cov[0] * l0[0] * l0[0] + 2 * cov[1] * l0[0] * l0[1] + 2 * cov[2] * l0[0] * l0[2]
      + cov[3] * l0[1] * l0[1] + 2 * cov[4] * l0[1] * l0[2] + cov[5] * l0[2] * l0[2];
    const c2 = [
      cov[0] - lam * l0[0] * l0[0], cov[1] - lam * l0[0] * l0[1], cov[2] - lam * l0[0] * l0[2],
      cov[3] - lam * l0[1] * l0[1], cov[4] - lam * l0[1] * l0[2], cov[5] - lam * l0[2] * l0[2]
    ];
    let w0 = powerVector(c2, 0.21, 1, 0.43, 48);
    const ld = w0[0] * l0[0] + w0[1] * l0[1] + w0[2] * l0[2];
    w0 = [w0[0] - ld * l0[0], w0[1] - ld * l0[1], w0[2] - ld * l0[2]];
    const lng = new Vector3(l0[0], l0[1], l0[2]).normalize();
    const nrm = new Vector3().crossVectors(lng, new Vector3(w0[0], w0[1], w0[2])).normalize();
    const wid = new Vector3().crossVectors(nrm, lng).normalize();
    // long extents and width profile: the widest cross-section sits in the blade, nearer the tip.
    let sMin = Infinity, sMax = -Infinity;
    for (let k = 0; k < pts.length; k += 3) {
      const dx = pts[k] - cx, dy = pts[k + 1] - cy, dz = pts[k + 2] - cz;
      const s = dx * lng.x + dy * lng.y + dz * lng.z;
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
    }
    const span = sMax - sMin || 1, bins = 10, widths = new Float32Array(bins);
    for (let k = 0; k < pts.length; k += 3) {
      const dx = pts[k] - cx, dy = pts[k + 1] - cy, dz = pts[k + 2] - cz;
      const s = dx * lng.x + dy * lng.y + dz * lng.z;
      const h = Math.abs(dx * wid.x + dy * wid.y + dz * wid.z);
      const b = Math.min(bins - 1, Math.max(0, Math.floor((s - sMin) / span * bins)));
      if (h > widths[b]) widths[b] = h;
    }
    let bestBin = 0;
    for (let b = 1; b < bins; b++) if (widths[b] > widths[bestBin]) bestBin = b;
    const sWide = sMin + (bestBin + 0.5) / bins * span, sMid = (sMin + sMax) / 2;
    if (sWide < sMid) { lng.negate(); wid.crossVectors(nrm, lng).normalize(); }
    rig.push({
      bone, parent: bone.parent, l: lng, w: wid, n: nrm,
      center: new Vector3(cx, cy, cz).addScaledVector(lng, sMid),
      lenLocal: span, len: 0, scale: 0
    });
  }
  return rig;
}

export function createBladeStormArmed({ scene, camera, arms, armsMesh, gunMesh } = {}) {
  if (!scene || !camera || !arms?.bones || !arms?.index) return null;
  const bone = name => arms.bones[arms.index.get(name)];
  const hands = {
    left: { hand: bone('L_Hand'), elbow: bone('L_Elbow'), seed: 0.17 },
    right: { hand: bone('R_Hand'), elbow: bone('R_Elbow'), seed: 0.63 }
  };
  if (!hands.left.hand || !hands.right.hand) return null;

  const group = new Group();
  group.name = 'jett-bladestorm-armed';
  group.visible = false;
  scene.add(group);

  const geometries = [], materials = [], textures = [], spinners = [];
  const track = (list, item) => { list.push(item); return item; };
  const additive = (uniforms, vertexShader, fragmentShader, extra = {}) => new ShaderMaterial(Object.assign({
    uniforms, vertexShader, fragmentShader, transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false,
    blending: AdditiveBlending, toneMapped: false, side: DoubleSide
  }, extra));

  // --- pack kunai rig: the real knife meshes, re-posed in view space through their bones ----------
  const rig = buildKnifeRig(gunMesh);
  let rigRoot = null;
  for (const r of rig) if (r && r.parent) { rigRoot = r.parent; break; }

  // --- wind trails behind each pommel --------------------------------------------------------------
  const trails = [];
  for (let i = 0; i < KNIFE_COUNT; i++) {
    const uniforms = { uTime: { value: 0 }, uFade: { value: 0 }, uSeed: { value: 0.13 + i * 0.19 }, uGain: { value: 1.45 } };
    const mesh = new Mesh(track(geometries, ribbonGeometry(TRAIL_SEGMENTS)), track(materials, additive(uniforms, flatVertex, trailFragment)));
    mesh.name = 'Blade Storm trail ' + (i + 1);
    mesh.frustumCulled = false;
    mesh.renderOrder = 12;
    mesh.visible = false;
    group.add(mesh);
    trails.push({ mesh, uniforms });
  }

  // --- hilt orbs -----------------------------------------------------------------------------------
  const orbGeometry = track(geometries, new PlaneGeometry(1, 1));
  const orbs = [];
  for (let i = 0; i < KNIFE_COUNT; i++) {
    const uniforms = { uFade: { value: 0 }, uPulse: { value: 0 } };
    const mesh = new Mesh(orbGeometry, track(materials, additive(uniforms, orbVertex, orbFragment)));
    mesh.name = 'Blade Storm orb ' + (i + 1);
    mesh.frustumCulled = false;
    mesh.renderOrder = 31;
    mesh.visible = false;
    group.add(mesh);
    orbs.push({ mesh, uniforms });
  }

  // --- equip vortex ring (one, at the raised right hand) ------------------------------------------
  const ringUniforms = { uTime: { value: 0 }, uFade: { value: 0 }, uSwirl: { value: 0 } };
  const ringMesh = new Mesh(track(geometries, new PlaneGeometry(1, 1)), track(materials, additive(ringUniforms, ringVertex, ringFragment)));
  ringMesh.name = 'Blade Storm vortex ring';
  ringMesh.frustumCulled = false;
  ringMesh.renderOrder = 30;
  ringMesh.visible = false;
  group.add(ringMesh);

  // --- wind streaks: one line from the left forearm band to the ring, two thin lines right of it ---
  const streaks = [];
  for (let i = 0; i < 3; i++) {
    const uniforms = { uTime: { value: 0 }, uFade: { value: 0 }, uSeed: { value: 0.41 + i * 0.27 }, uGain: { value: i === 0 ? 0.85 : 0.70 } };
    const mesh = new Mesh(track(geometries, ribbonGeometry(10)), track(materials, additive(uniforms, flatVertex, trailFragment)));
    mesh.name = i === 0 ? 'Blade Storm wind line' : 'Blade Storm wind streak ' + (i - 1);
    mesh.frustumCulled = false;
    mesh.renderOrder = 28;
    mesh.visible = false;
    group.add(mesh);
    streaks.push({ mesh, uniforms });
  }

  // --- forearm glow (veins in idle, band on the left arm in equip) ---------------------------------
  for (const key of ['left', 'right']) {
    const h = hands[key];
    h.armUniforms = { uTime: { value: 0 }, uFade: { value: 0 }, uSeed: { value: h.seed }, uBand: { value: 0 } };
    h.armGeometry = track(geometries, ribbonGeometry(10));
    const mesh = new Mesh(h.armGeometry, track(materials, additive(h.armUniforms, flatVertex, armFragment)));
    mesh.name = 'Blade Storm forearm glow ' + key;
    mesh.frustumCulled = false;
    mesh.renderOrder = 24;
    mesh.visible = false;
    group.add(mesh);
    h.arm = mesh;
    h.armSegments = h.armGeometry.userData.segments;
    h.from = new Vector3(); h.to = new Vector3();
  }

  // --- dissolve smoke ------------------------------------------------------------------------------
  const smokeTex = track(textures, smokeTexture());
  const puffs = [];
  for (let i = 0; i < 5; i++) {
    const material = track(materials, new SpriteMaterial({
      map: smokeTex, color: i === 0 ? 0xd2dce4 : 0xe6eef4, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      toneMapped: false, blending: NormalBlending, rotation: 0
    }));
    const sprite = track(spinners, new Sprite(material));
    sprite.name = 'Blade Storm smoke ' + i;
    sprite.renderOrder = 9;
    sprite.visible = false;
    group.add(sprite);
    puffs.push({ sprite, phase: i * 1.257 + 0.3, index: i });
  }

  // --- cyan boost on the teal trim of the arms material --------------------------------------------
  const armMaterial = Array.isArray(armsMesh?.material) ? armsMesh.material[0] : armsMesh?.material;
  const armBoost = { uArmed: { value: 0 }, uTime: { value: 0 } };
  let savedCompile = null, savedKey = null, patched = false;
  if (armMaterial && typeof armMaterial.onBeforeCompile !== 'undefined') {
    savedCompile = armMaterial.onBeforeCompile;
    savedKey = armMaterial.customProgramCacheKey;
    armMaterial.onBeforeCompile = function (shader, renderer) {
      if (typeof savedCompile === 'function') savedCompile.call(armMaterial, shader, renderer);
      shader.uniforms.bsArmArmed = armBoost.uArmed;
      shader.uniforms.bsArmTime = armBoost.uTime;
      shader.fragmentShader = 'uniform float bsArmArmed;\nuniform float bsArmTime;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float bsTeal = clamp((diffuseColor.b + diffuseColor.g * 0.55 - diffuseColor.r * 1.5) * 2.4, 0.0, 1.0);
    totalEmissiveRadiance += vec3(0.14, 0.62, 1.0) * bsTeal * bsArmArmed * (0.85 + 0.15 * sin(bsArmTime * 4.0));
  }`);
    };
    armMaterial.customProgramCacheKey = function () {
      const base = typeof savedKey === 'function' ? savedKey.call(armMaterial) : '';
      return base + ':jett-bladestorm-armed-v2';
    };
    armMaterial.needsUpdate = true;
    patched = true;
  }

  // --- state ---------------------------------------------------------------------------------------
  let fade = 0, lastSeconds = null, disposed = false, wasEquip = false, lastEquipAge = 0, smokeStart = -1;
  const smokeCenter = { x: 0, y: 0, z: 0 };
  const fly = [];
  const flyFrom = [];
  for (let i = 0; i < KNIFE_COUNT; i++) {
    fly.push({ active: false, t0: 0, dur: 0.34, bend: 0.15 });
    flyFrom.push({ x: 0, y: 0, z: 0, a: 0 });
  }
  const idleW = new Array(KNIFE_COUNT).fill(1);
  const poses = [];
  for (let i = 0; i < KNIFE_COUNT; i++) poses.push({ x: 0, y: 0, z: 0, a: 0 });
  const curPose = { x: 0, y: 0, z: 0, a: 0 }, poseA = { x: 0, y: 0, z: 0, a: 0 }, poseB = { x: 0, y: 0, z: 0, a: 0 };
  const camQuat = new Quaternion(), camQuatInv = new Quaternion(), camBack = new Vector3(), camRight = new Vector3(), camUp = new Vector3();
  const camPos = new Vector3(), handWorld = new Vector3(), elbowWorld = new Vector3(), ringCam = { x: 0, y: 0, z: 0 };
  const ringWorld = new Vector3(), sideV = new Vector3(), dirV = new Vector3(), scratch = new Vector3();
  const vecA = new Vector3(), vecB = new Vector3(), vecC = new Vector3(), vecD = new Vector3();
  const _mB = new Matrix4(), _mA = new Matrix4(), _mR = new Matrix4(), _mInv = new Matrix4(), _mWorld = new Matrix4(), _mLocal = new Matrix4();
  const _qA = new Quaternion(), _qB = new Quaternion();
  const _vScale = new Vector3();
  const trailX = new Float32Array(TRAIL_SEGMENTS + 1), trailY = new Float32Array(TRAIL_SEGMENTS + 1);

  function camToWorld(x, y, z, out) { return out.set(x, y, z).applyQuaternion(camQuat).add(camPos); }

  function slotPose(out, i, seconds, tanH, tanV) {
    const s = SLOTS[i];
    const d = IDLE_DEPTH + 0.025 * Math.sin(seconds * 1.15 + s.phase * 1.9);
    out.x = (s.ndc[0] + 0.006 * Math.sin(seconds * 0.9 + s.phase)) * tanH * d;
    out.y = (s.ndc[1] + 0.014 * Math.sin(seconds * 1.6 + s.phase * 2.3)) * tanV * d;
    out.z = -d;
    out.a = s.deg * Math.PI / 180 + 0.045 * Math.sin(seconds * 1.25 + s.phase * 1.4);
    return out;
  }

  function ringPose(out, i, seconds, radius) {
    const th = seconds * RING_SPIN + i * TAU / 5 + 0.35;
    const rad = radius * RING_ORBIT;
    out.x = ringCam.x + Math.cos(th) * rad;
    out.y = ringCam.y + Math.sin(th) * rad;
    out.z = ringCam.z + 0.012 + 0.02 * Math.sin(th + 0.5);
    out.a = th + Math.PI / 2 - 0.12;
    return out;
  }

  function arcBlend(out, A, B, u, bend) {
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1e-6;
    const cx = (A.x + B.x) * 0.5 - dy / len * bend * len, cy = (A.y + B.y) * 0.5 + dx / len * bend * len;
    const v = 1 - u;
    out.x = v * v * A.x + 2 * v * u * cx + u * u * B.x;
    out.y = v * v * A.y + 2 * v * u * cy + u * u * B.y;
    out.z = A.z + (B.z - A.z) * u;
    const da = Math.atan2(Math.sin(B.a - A.a), Math.cos(B.a - A.a));
    out.a = A.a + da * u;
    return out;
  }

  function applyKnife(i, pose, scaleK, yaw) {
    const r = rig[i];
    if (!r) return;
    const e = r.parent.matrixWorld.elements;
    const s = Math.hypot(e[0], e[1], e[2]) || 0.01;
    const k = scaleK;
    r.len = r.lenLocal * s * k;
    const ca = Math.cos(pose.a), sa = Math.sin(pose.a), cb = Math.cos(yaw), sb = Math.sin(yaw);
    // knife axes in camera space: a = tip direction, b = width axis, c = blade normal facing the camera
    vecA.set(ca * cb, sa * cb, -sb);
    vecB.set(-sa, ca, 0);
    vecC.set(sa * sb, -ca * sb, cb);
    _mA.makeBasis(vecA, vecB, vecC);
    _mB.makeBasis(r.l, r.w, r.n);
    _mR.copy(_mA).multiply(_mB.transpose());
    _qA.setFromRotationMatrix(_mR);
    _qB.copy(camQuat).multiply(_qA);
    camToWorld(pose.x, pose.y, pose.z, vecA);
    vecB.copy(r.center).multiplyScalar(s * k).applyQuaternion(_qB);
    vecC.copy(vecA).sub(vecB);
    // Set the bone through its matrix: the gun armature root is mirrored (negative determinant), so a
    // quaternion built from the parent quat would flip the knife. parentWorld^-1 * world keeps the
    // tip on the requested view-space axis; decompose stores the mirror in the local scale.
    _vScale.set(s * k, s * k, s * k);
    _mWorld.compose(vecC, _qB, _vScale);
    _mInv.copy(r.parent.matrixWorld).invert();
    _mLocal.copy(_mInv).multiply(_mWorld);
    _mLocal.decompose(r.bone.position, r.bone.quaternion, r.bone.scale);
  }

  // Ribbon in camera space: trail leaves the pommel and streams outward with a soft widening.
  function setTrail(mesh, pose, L, seconds, seed) {
    const segments = mesh.geometry.userData.segments;
    const arr = mesh.geometry.attributes.position.array;
    const ca = Math.cos(pose.a), sa = Math.sin(pose.a);
    const qx = pose.x - ca * 0.42 * L, qy = pose.y - sa * 0.42 * L, qz = pose.z + 0.015;
    const ql = Math.hypot(qx, qy);
    let ox = -ca, oy = -sa;
    if (ql > 0.15) { ox = qx / ql; oy = qy / ql; }
    for (let k = 0; k <= segments; k++) {
      const s = k / segments;
      const wave = Math.sin(s * 5.6 - seconds * 2.4 + seed * 6.0) * 0.085 * s + Math.sin(s * 2.3 + seconds * 1.1 + seed * 3.0) * 0.050 * s;
      const along = L * (0.52 * s + 1.00 * s * s);
      const back = L * 0.14 * s;
      trailX[k] = qx + ox * along - oy * wave * L - ca * back;
      trailY[k] = qy + oy * along + ox * wave * L - sa * back;
    }
    for (let k = 0; k <= segments; k++) {
      const k0 = Math.max(0, k - 1), k1 = Math.min(segments, k + 1);
      let dx = trailX[k1] - trailX[k0], dy = trailY[k1] - trailY[k0];
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const hw = L * (0.014 + 0.150 * Math.pow(k / segments, 1.0));
      camToWorld(trailX[k] - dy * hw, trailY[k] + dx * hw, qz, vecA);
      camToWorld(trailX[k] + dy * hw, trailY[k] - dx * hw, qz, vecB);
      const o = k * 6;
      arr[o] = vecA.x; arr[o + 1] = vecA.y; arr[o + 2] = vecA.z;
      arr[o + 3] = vecB.x; arr[o + 4] = vecB.y; arr[o + 5] = vecB.z;
    }
    mesh.geometry.attributes.position.needsUpdate = true;
  }

  // Thin world-space ribbon from A to B, width along sideVec, optional bow along bowVec.
  function setLine(mesh, A, B, sideVec, halfW, bowVec, bowAmt) {
    const segments = mesh.geometry.userData.segments;
    const arr = mesh.geometry.attributes.position.array;
    for (let k = 0; k <= segments; k++) {
      const t = k / segments;
      const bow = Math.sin(Math.PI * t) * bowAmt;
      scratch.lerpVectors(A, B, t);
      if (bowVec && bow) scratch.addScaledVector(bowVec, bow);
      const o = k * 6;
      arr[o] = scratch.x - sideVec.x * halfW; arr[o + 1] = scratch.y - sideVec.y * halfW; arr[o + 2] = scratch.z - sideVec.z * halfW;
      arr[o + 3] = scratch.x + sideVec.x * halfW; arr[o + 4] = scratch.y + sideVec.y * halfW; arr[o + 5] = scratch.z + sideVec.z * halfW;
    }
    mesh.geometry.attributes.position.needsUpdate = true;
  }

  // Forearm ribbon from below the elbow to the wrist.
  function setArmRibbon(h, fromT, toT) {
    const ep = elbowWorld, hp = handWorld;
    h.from.lerpVectors(ep, hp, fromT);
    h.to.lerpVectors(ep, hp, toT);
    dirV.subVectors(hp, ep);
    if (dirV.lengthSq() < 1e-8) return false;
    dirV.normalize();
    sideV.crossVectors(dirV, camBack);
    if (sideV.lengthSq() < 1e-8) sideV.copy(camRight);
    sideV.normalize();
    const segments = h.armSegments;
    const arr = h.armGeometry.attributes.position.array;
    for (let k = 0; k <= segments; k++) {
      const t = k / segments;
      scratch.lerpVectors(h.from, h.to, t).addScaledVector(camBack, 0.022);
      const w = 0.064 * (0.24 + 0.76 * Math.sin(Math.PI * t));
      const o = k * 6;
      arr[o] = scratch.x - sideV.x * w; arr[o + 1] = scratch.y - sideV.y * w; arr[o + 2] = scratch.z - sideV.z * w;
      arr[o + 3] = scratch.x + sideV.x * w; arr[o + 4] = scratch.y + sideV.y * w; arr[o + 5] = scratch.z + sideV.z * w;
    }
    h.armGeometry.attributes.position.needsUpdate = true;
    return true;
  }

  function update(state, shotAge, equipElapsed, visible) {
    if (disposed) return;
    const seconds = Number.isFinite(state?.seconds) ? state.seconds : 0;
    const dt = lastSeconds === null ? 0.016 : Math.min(0.1, Math.max(0, seconds - lastSeconds));
    lastSeconds = seconds;
    const count = state?.jett?.knives ?? 5;
    const ads = Math.min(1, Math.max(0, state?.adsBlend || 0));
    const want = visible && count > 0 ? 1 : 0;
    fade += (want - fade) * (1 - Math.exp(-dt * 14));
    if (want < 0.01 && fade < 0.015) fade = 0;
    if (fade < 0.001) {
      group.visible = false;
      armBoost.uArmed.value = 0;
      return;
    }
    group.visible = true;

    const pulse = Number.isFinite(shotAge) && shotAge >= 0 && shotAge < 0.3 ? 1 - shotAge / 0.3 : 0;
    const vfx = fade * (1 - 0.55 * ads);

    camera.getWorldPosition(camPos);
    camera.getWorldQuaternion(camQuat);
    camQuatInv.copy(camQuat).invert();
    camRight.set(1, 0, 0).applyQuaternion(camQuat);
    camUp.set(0, 1, 0).applyQuaternion(camQuat);
    camBack.set(0, 0, 1).applyQuaternion(camQuat);
    const tanV = Math.tan((Number.isFinite(camera.fov) && camera.fov > 1 ? camera.fov : 70.53) * Math.PI / 360);
    const tanH = tanV * (Number.isFinite(camera.aspect) && camera.aspect > 0.1 ? camera.aspect : 16 / 9);

    // Vortex ring centre in camera space: just above the raised right palm, a little toward the camera.
    hands.right.hand.getWorldPosition(handWorld);
    vecA.copy(handWorld).addScaledVector(camUp, 0.088).addScaledVector(camRight, 0.020).addScaledVector(camBack, 0.024);
    ringWorld.copy(vecA);
    vecA.sub(camPos).applyQuaternion(camQuatInv);
    ringCam.x = vecA.x; ringCam.y = vecA.y; ringCam.z = vecA.z;

    const equipAge = equipElapsed !== null && equipElapsed !== undefined && Number.isFinite(equipElapsed) ? Math.max(0, equipElapsed) : null;

    // Equip timeline scalars.
    let ringA = 0, swirl = 0, ringScale = 1, bandA = 0;
    if (equipAge !== null) {
      ringA = smoothstep(0.03, 0.17, equipAge) * (1 - smoothstep(0.76, 0.92, equipAge));
      swirl = ringA * (1 - smoothstep(0.68, 0.84, equipAge));
      ringScale = 0.62 + 0.38 * smoothstep(0.0, 0.24, equipAge) + 0.10 * smoothstep(0.76, 0.94, equipAge);
      bandA = smoothstep(0.30, 0.50, equipAge) * (1 - smoothstep(0.74, 0.90, equipAge));
    }
    const ringR = RING_RADIUS * ringScale;

    // Transitions between equip and idle.
    if (equipAge !== null) {
      if (equipAge >= 0.84 && smokeStart < 0) {
        smokeStart = seconds - (equipAge - 0.84);
        smokeCenter.x = ringCam.x; smokeCenter.y = ringCam.y; smokeCenter.z = ringCam.z;
      }
      wasEquip = true;
      lastEquipAge = equipAge;
    } else if (wasEquip) {
      wasEquip = false;
      const prevAge = lastEquipAge;
      lastEquipAge = 0;
      if (prevAge > 0.25 && prevAge < 1.15) {
        for (let i = 0; i < KNIFE_COUNT; i++) {
          ringPose(flyFrom[i], i, seconds, RING_RADIUS);
          fly[i].active = true;
          fly[i].t0 = seconds + i * 0.025;
          fly[i].dur = 0.34;
          fly[i].bend = (i % 2 ? -1 : 1) * 0.16;
        }
      }
    }

    // --- knife poses: real pack kunai through their bones ------------------------------------------
    for (let i = 0; i < KNIFE_COUNT; i++) {
      let knifeScale = IDLE_KNIFE_SCALE, yaw = 0;
      if (equipAge !== null) {
        const relIn = (equipAge - (0.02 + i * 0.018)) / 0.20;
        const outStart = 0.90 + i * 0.032;
        if (relIn < 1) {
          const u = easeOut(clamp01(relIn));
          slotPose(poseA, i, seconds, tanH, tanV);
          ringPose(poseB, i, seconds, ringR);
          arcBlend(curPose, poseA, poseB, u, (i % 2 ? 1 : -1) * 0.10);
          idleW[i] = 1 - u;
          knifeScale = IDLE_KNIFE_SCALE + (RING_KNIFE_SCALE - IDLE_KNIFE_SCALE) * u;
          yaw = 0.10 * (i % 2 ? 1 : -1) * (1 - u);
        } else if (equipAge < outStart) {
          ringPose(curPose, i, seconds, ringR);
          idleW[i] = 0;
          knifeScale = RING_KNIFE_SCALE;
          yaw = 0.25 * Math.sin(seconds * RING_SPIN + i * TAU / 5 + 1.0);
        } else {
          const u = easeOut(clamp01((equipAge - outStart) / 0.36));
          ringPose(poseA, i, seconds, ringR);
          slotPose(poseB, i, seconds, tanH, tanV);
          arcBlend(curPose, poseA, poseB, u, (i % 2 ? -1 : 1) * 0.18);
          idleW[i] = u;
          knifeScale = RING_KNIFE_SCALE + (IDLE_KNIFE_SCALE - RING_KNIFE_SCALE) * u;
          yaw = 0.10 * (i % 2 ? 1 : -1) * u;
        }
      } else {
        if (fly[i].active) {
          const raw = (seconds - fly[i].t0) / fly[i].dur;
          if (raw >= 1) fly[i].active = false;
        }
        if (fly[i].active) {
          const u = easeOut(clamp01((seconds - fly[i].t0) / fly[i].dur));
          slotPose(poseB, i, seconds, tanH, tanV);
          arcBlend(curPose, flyFrom[i], poseB, u, fly[i].bend);
          idleW[i] = u * u;
        } else {
          slotPose(curPose, i, seconds, tanH, tanV);
          idleW[i] = 1;
        }
        yaw = 0.10 * (i % 2 ? 1 : -1);
      }
      const p = poses[i];
      p.x = curPose.x; p.y = curPose.y; p.z = curPose.z; p.a = curPose.a; p.s = knifeScale;
      applyKnife(i, p, knifeScale, yaw);
    }
    if (rigRoot) {
      rigRoot.updateMatrixWorld(true);
      gunMesh.skeleton.update();
    }

    // --- per-knife VFX: wind trails and hilt orbs --------------------------------------------------
    for (let i = 0; i < KNIFE_COUNT; i++) {
      const r = rig[i];
      const L = r && r.len ? r.len : FALLBACK_KNIFE_LEN;
      const w = idleW[i];
      const trailA = vfx * w;
      const trail = trails[i];
      const pose = poses[i];
      trail.mesh.visible = trailA > 0.01;
      if (trail.mesh.visible) {
        setTrail(trail.mesh, pose, L, seconds, 0.13 + i * 0.19);
        trail.uniforms.uTime.value = seconds;
        trail.uniforms.uFade.value = trailA;
      }
      const orbA = vfx * w * (1 + 0.5 * pulse);
      const orb = orbs[i];
      orb.mesh.visible = orbA > 0.01;
      if (orb.mesh.visible) {
        const ca = Math.cos(pose.a), sa = Math.sin(pose.a);
        camToWorld(pose.x - ca * 0.13 * L, pose.y - sa * 0.13 * L, pose.z + 0.02, vecA);
        orb.mesh.position.copy(vecA);
        orb.mesh.quaternion.copy(camQuat);
        const os = 0.115 * (L / FALLBACK_KNIFE_LEN);
        orb.mesh.scale.set(os, os, 1);
        orb.uniforms.uFade.value = orbA;
        orb.uniforms.uPulse.value = pulse;
      }
    }

    // --- vortex ring, wind lines and dissolve smoke (equip) ----------------------------------------
    const ringOn = equipAge !== null && vfx * ringA > 0.01;
    ringMesh.visible = ringOn;
    if (ringOn) {
      ringMesh.position.copy(ringWorld);
      ringMesh.quaternion.copy(camQuat);
      const size = ringR * 2 * 1.5;
      ringMesh.scale.set(size, size, 1);
      ringUniforms.uTime.value = seconds;
      ringUniforms.uFade.value = vfx * ringA;
      ringUniforms.uSwirl.value = ringA > 0.001 ? swirl / ringA : 0;
    }

    const lineA = vfx * bandA;
    const windLine = streaks[0];
    hands.left.elbow && hands.left.elbow.getWorldPosition(elbowWorld);
    hands.left.hand.getWorldPosition(handWorld);
    windLine.mesh.visible = lineA > 0.01;
    if (windLine.mesh.visible) {
      vecB.lerpVectors(elbowWorld, handWorld, 0.86).addScaledVector(camBack, 0.03); // left wrist band
      vecC.copy(ringWorld).addScaledVector(camRight, -ringR * 1.02).addScaledVector(camUp, -ringR * 0.06);
      setLine(windLine.mesh, vecB, vecC, camUp, 0.0042, camUp, -0.018 * Math.min(1, vecB.distanceTo(vecC) / 0.4));
      windLine.uniforms.uTime.value = seconds;
      windLine.uniforms.uFade.value = lineA;
    }
    for (let s = 1; s <= 2; s++) {
      const streak = streaks[s];
      const sa = vfx * ringA * (s === 1 ? 0.85 : 0.6);
      streak.mesh.visible = ringOn && sa > 0.01;
      if (!streak.mesh.visible) continue;
      const yo = s === 1 ? 0.16 : -0.22, len = s === 1 ? 0.95 : 0.62;
      vecB.copy(ringWorld).addScaledVector(camRight, ringR * 0.94).addScaledVector(camUp, ringR * yo);
      vecC.copy(vecB).addScaledVector(camRight, ringR * len).addScaledVector(camUp, ringR * (s === 1 ? 0.10 : -0.05));
      setLine(streak.mesh, vecB, vecC, camUp, 0.0036, camUp, 0.006);
      streak.uniforms.uTime.value = seconds;
      streak.uniforms.uFade.value = sa;
    }

    let smokeT = -1;
    if (smokeStart >= 0) smokeT = seconds - smokeStart;
    if (smokeT > 0.62) { smokeStart = -1; smokeT = -1; }
    const smokeEnv = smokeT >= 0 ? smoothstep(0, 0.05, smokeT) * (1 - smoothstep(0.20, 0.58, smokeT)) : 0;
    const smokeVis = smokeEnv * vfx;
    const smokeR = RING_RADIUS * 1.04;
    for (const p of puffs) {
      const sprite = p.sprite;
      sprite.visible = smokeVis > 0.01;
      if (!sprite.visible) continue;
      const grow = 0.45 + 0.30 * Math.min(1, smokeT / 0.5);
      let px, py, pz, size, opacity;
      if (p.index === 0) {
        px = smokeCenter.x; py = smokeCenter.y + 0.03 * smokeT; pz = smokeCenter.z + 0.004;
        size = smokeR * 2.3 * (0.78 + 1.25 * smokeT);
        opacity = 0.46 * smokeEnv;
      } else {
        const ang = p.phase + smokeT * 1.6;
        const rad = smokeR * grow;
        px = smokeCenter.x + Math.cos(ang) * rad;
        py = smokeCenter.y + Math.sin(ang) * rad * 0.9 + 0.06 * smokeT;
        pz = smokeCenter.z + 0.012;
        size = smokeR * (1.25 + 1.55 * smokeT);
        opacity = 0.66 * smokeEnv * (0.82 + 0.18 * Math.sin(p.phase * 3.0 + smokeT * 9.0));
      }
      camToWorld(px, py, pz, vecA);
      sprite.position.copy(vecA);
      sprite.scale.set(size, size, 1);
      sprite.material.opacity = opacity * vfx;
      sprite.material.rotation = smokeT * 1.3 + p.phase;
    }

    // --- forearm glow: idle sheen on both arms, equip band on the left arm -------------------------
    let idleAmt = 0;
    if (equipAge === null) {
      idleAmt = (idleW[0] + idleW[1] + idleW[2] + idleW[3]) / 4;
    }
    for (const key of ['left', 'right']) {
      const h = hands[key];
      const isLeft = key === 'left';
      const idleGlow = equipAge === null;
      const idleA = idleGlow ? vfx * idleAmt * (isLeft ? 0.34 : 0.58) * (1 + 0.6 * pulse) : 0;
      const bandGlow = isLeft && equipAge !== null ? vfx * bandA * 1.15 : 0;
      const armA = Math.max(idleA, bandGlow);
      let ok = false;
      if (armA > 0.01 && h.elbow) {
        h.elbow.getWorldPosition(elbowWorld);
        h.hand.getWorldPosition(handWorld);
        if (elbowWorld.distanceToSquared(handWorld) > 1e-6) ok = setArmRibbon(h, 0.12, 0.96);
      }
      h.arm.visible = ok;
      if (ok) {
        h.armUniforms.uTime.value = seconds;
        h.armUniforms.uFade.value = armA;
        h.armUniforms.uBand.value = bandGlow > idleA ? 1 : 0;
      }
    }
    // keep the left hand position fresh for the wind line on the next frame path
    hands.left.hand.getWorldPosition(handWorld);

    if (patched) {
      armBoost.uArmed.value = fade * (equipAge === null ? 0.45 : 0.28);
      armBoost.uTime.value = seconds;
    }
  }

  const debug = { rig, poses, idleW, get fade() { return fade; }, get ring() { return ringCam; } };
  if (typeof window !== 'undefined') window.__aimBladeArmedDebug = debug;

  function dispose() {
    if (disposed) return;
    disposed = true;
    scene.remove(group);
    if (typeof window !== 'undefined' && window.__aimBladeArmedDebug === debug) delete window.__aimBladeArmedDebug;
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    if (patched) {
      armMaterial.onBeforeCompile = savedCompile;
      armMaterial.customProgramCacheKey = savedKey;
      armMaterial.needsUpdate = true;
    }
  }

  return { update, dispose, group, get fade() { return fade; } };
}
