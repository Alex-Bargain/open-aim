// audit-smokes-v1 (26 Dec 2026): checks the default smoke spots (app/default-smokes.js) against the
// real map meshes (app/site/aim-maps/<map>.glb, fallback base/aim-maps/) and the collision floor.
//   node scripts/audit-smokes.mjs            all maps
//   node scripts/audit-smokes.mjs --map jam  one map
//   node scripts/audit-smokes.mjs --json     machine-readable result
//   node scripts/audit-smokes.mjs --ci       CI gate (floor height, edge, wall clip): every spot must pass, except
//                                            the KNOWN_BAD spots, which may not get worse
//   node scripts/audit-smokes.mjs --map rook --spots spots.json [--json]
//                                            check a spot list from a JSON file instead of app/default-smokes.js:
//                                            { "sites": { "A": [[name,x,y,z,cuts],...] } } or { "<mapId>": { "sites": ... } }
//   node scripts/audit-smokes.mjs --map rook --near x,z [--radius 8] [--y floor] [--limit 12] [--json]
//                                            list clean floor spots (floor ok, edge >= 1.5 m, wall clip poke <= 0.25 m)
//                                            around (x,z), nearest first (one per floor level, or only --y +-0.3 m)
// What is checked for every spot [callout, x, y, z, cuts]:
//   1. floor   y is the collision floor at (x, z) (within 2 cm).
//   2. ledge   the spot is at least 1.5 m from a drop of the same floor (no rim, ledge or small island).
//   3. wall clip   the smoke is the engine's plain ball: centre (x, y + 0.65, z), radius 4.1 m (Omen smoke,
//      see JQ.omen in app/site/next/js/CnrSARj_.js). The ball must not pass through a wall-like real-mesh
//      surface: for every walkable floor point within 12 m on the same floor level (±0.6 m, 0.5 m grid,
//      eye height 1.6 m) the first wall-like surface between the ball centre and that point must be at
//      least 4.1 - 0.25 m away.
//      poke = 4.1 - distance: the part of the ball that sticks out on the far side of that wall and is
//      visible there (the engine has no wall clip; the ball is a sphere with depth test only).
//   "wall-like" = face of a map node at least 2.2 m tall whose normal is not close to vertical (|ny| < 0.5);
//   floors, ramps, ceilings and small props are not walls.
// Exits 1 when a spot fails a check; with --ci, also when a spot gets worse than its budget or a KNOWN_BAD spot is gone.
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { createRequire } from "module";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireApp = createRequire(path.join(ROOT, "app/package.json"));
let MeshoptDecoder;
try { const mod = await import(pathToFileURL(requireApp.resolve("meshoptimizer/decoder")).href); MeshoptDecoder = mod.MeshoptDecoder || mod.default; }
catch { console.error("audit-smokes: missing meshoptimizer. Run `npm ci` in app\\ first."); process.exit(2); }
if (!MeshoptDecoder || !MeshoptDecoder.ready) { console.error("audit-smokes: bad meshoptimizer decoder."); process.exit(2); }
const ds = requireApp(path.join(ROOT, "app/default-smokes.js"));

const R = 4.1, LIFT = 0.65, TOL = 0.25, FLOOR_TOL = 0.02, EDGE_MIN = 1.5, LEAK_R = 12, STEP = 0.5, EYE = 1.6;
const args = process.argv.slice(2);
const argOf = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const onlyMap = argOf("--map");
const asJson = args.includes("--json");
const ci = args.includes("--ci");
const spotsFile = argOf("--spots");
const nearArg = argOf("--near");
const nearY = argOf("--y") !== null ? Number(argOf("--y")) : null;
const nearRadius = argOf("--radius") !== null ? Number(argOf("--radius")) : 8;
const nearLimit = argOf("--limit") !== null ? Number(argOf("--limit")) : 12;
const nearMax = argOf("--max") !== null ? Number(argOf("--max")) : 80; // wall-clip checks at most (each is slow)
// spot lists: app/default-smokes.js, or a JSON file with the same shape ({ sites } or { <mapId>: { sites } })
let SPECS = ds.MAPS;
if (spotsFile) {
  const raw = JSON.parse(fs.readFileSync(spotsFile, "utf8"));
  if (raw && raw.sites) SPECS = { [onlyMap || "map"]: { name: onlyMap || "map", sites: raw.sites } };
  else if (raw && typeof raw === "object") {
    SPECS = {};
    for (const [id, spec] of Object.entries(raw)) if (spec && spec.sites) SPECS[id] = spec;
  } else { console.error("audit-smokes: bad --spots file"); process.exit(2); }
}

// ---------- GLB reader (meshopt compressed, quantized positions in UE cm) ----------
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul4(a, b) {
  const c = new Array(16);
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[col * 4 + k];
    c[col * 4 + row] = s;
  }
  return c;
}
function localMatrix(n) {
  if (n.matrix) return n.matrix;
  const t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
function parseGlb(file) {
  const b = fs.readFileSync(file);
  if (b.toString("utf8", 0, 4) !== "glTF") throw new Error("not a GLB: " + file);
  let off = 12, json = null, bin = null;
  while (off + 8 <= b.length) {
    const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4), data = b.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString("utf8"));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}
class MapGlb {
  constructor(file) {
    this.file = file;
    const { json, bin } = parseGlb(file);
    this.json = json; this.bin = bin;
    this.primCache = new Map(); this.rawViewCache = new Map();
    this.nodes = [];
    const walk = (idx, parent, depth, groupName) => {
      if (depth > 64) return;
      const n = json.nodes[idx];
      const world = mul4(parent, localMatrix(n));
      const g = n.name || groupName;
      if (n.mesh !== undefined) this.nodes.push({ name: n.name || groupName || "", mesh: n.mesh, m: world });
      for (const c of n.children || []) walk(c, world, depth + 1, g);
    };
    const scene = json.scenes[json.scene || 0];
    for (const r of (scene && scene.nodes) || []) walk(r, IDENT, 0, "");
    // world AABB height per node, from the POSITION accessor bounds of its mesh
    this.meshBounds = (json.meshes || []).map((mesh) => {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const p of mesh.primitives) {
        const pa = json.accessors[p.attributes.POSITION];
        if (!pa || !pa.min || !pa.max) continue;
        x0 = Math.min(x0, pa.min[0]); y0 = Math.min(y0, pa.min[1]); z0 = Math.min(z0, pa.min[2]);
        x1 = Math.max(x1, pa.max[0]); y1 = Math.max(y1, pa.max[1]); z1 = Math.max(z1, pa.max[2]);
      }
      return [x0, y0, z0, x1, y1, z1];
    });
    this.heights = this.nodes.map((n) => {
      const m = n.m, b = this.meshBounds[n.mesh];
      if (!b || !isFinite(b[0])) return 0;
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        const x = i & 1 ? b[3] : b[0], y = i & 2 ? b[4] : b[1], z = i & 4 ? b[5] : b[2];
        const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
        if (wy < y0) y0 = wy; if (wy > y1) y1 = wy;
      }
      return y1 - y0;
    });
  }
  viewBytes(bvIndex) {
    if (this.rawViewCache.has(bvIndex)) return this.rawViewCache.get(bvIndex);
    const bv = this.json.bufferViews[bvIndex];
    const ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
    let out;
    if (ext) {
      const src = this.bin.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength);
      const raw = new Uint8Array(ext.count * (ext.byteStride || 1));
      MeshoptDecoder.decodeGltfBuffer(raw, ext.count, ext.byteStride || 1, src, ext.mode || "ATTRIBUTES", ext.filter || "NONE");
      out = raw;
    } else out = this.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    this.rawViewCache.set(bvIndex, out);
    return out;
  }
  readAccessor(idx, asIndex) {
    const a = this.json.accessors[idx], nc = NCOMP[a.type], Ctor = COMP[a.componentType];
    const bv = this.json.bufferViews[a.bufferView];
    const ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
    const bpe = Ctor.BYTES_PER_ELEMENT * nc;
    const stride = (ext && ext.byteStride) || bv.byteStride || bpe;
    const bytes = this.viewBytes(a.bufferView), start = a.byteOffset || 0;
    if (a.componentType === 5126) {
      const out = new Float32Array(a.count * nc);
      if (stride === bpe) out.set(new Float32Array(bytes.buffer, bytes.byteOffset + start, a.count * nc));
      else for (let i = 0; i < a.count; i++) for (let k = 0; k < nc; k++) out[i * nc + k] = new DataView(bytes.buffer, bytes.byteOffset + start + i * stride + k * 4, 4).getFloat32(0, true);
      return out;
    }
    if (asIndex) {
      const out = new Uint32Array(a.count);
      const dv = new DataView(bytes.buffer, bytes.byteOffset + start);
      for (let i = 0; i < a.count; i++) out[i] = Ctor === Uint32Array ? dv.getUint32(i * stride, true) : Ctor === Uint16Array ? dv.getUint16(i * stride, true) : dv.getUint8(i * stride);
      return out;
    }
    // quantized integer vertex attribute: positions are stored as plain numbers in UE cm
    const out = new Float32Array(a.count * nc), dv = new DataView(bytes.buffer, bytes.byteOffset + start);
    const maxVal = a.componentType === 5123 ? 65535 : a.componentType === 5121 ? 255 : a.componentType === 5122 ? 32767 : 127;
    const get = (o) => a.componentType === 5123 ? dv.getUint16(o, true) : a.componentType === 5121 ? dv.getUint8(o) : a.componentType === 5122 ? dv.getInt16(o, true) : dv.getInt8(o);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < nc; k++) {
      const raw = get(i * stride + k * Ctor.BYTES_PER_ELEMENT);
      out[i * nc + k] = a.normalized ? raw / maxVal : raw;
    }
    return out;
  }
  prim(meshIdx, primIdx) {
    const key = meshIdx + ":" + primIdx;
    if (this.primCache.has(key)) return this.primCache.get(key);
    const p = this.json.meshes[meshIdx].primitives[primIdx];
    const pos = this.readAccessor(p.attributes.POSITION, false);
    const idx = p.indices !== undefined ? this.readAccessor(p.indices, true) : null;
    const out = { pos, idx, verts: pos.length / 3, tris: (idx ? idx.length : pos.length / 3) / 3 | 0 };
    this.primCache.set(key, out);
    return out;
  }
  nodeTris(nodeIdx, out) {
    const n = this.nodes[nodeIdx], m = n.m, mesh = this.json.meshes[n.mesh];
    for (let pi = 0; pi < mesh.primitives.length; pi++) {
      const { pos, idx, verts, tris } = this.prim(n.mesh, pi);
      const w = new Float32Array(verts * 3);
      for (let i = 0; i < verts; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        w[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
        w[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        w[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
      for (let t = 0; t < tris; t++) {
        const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        out.push([w[a * 3], w[a * 3 + 1], w[a * 3 + 2], w[b * 3], w[b * 3 + 1], w[b * 3 + 2], w[c * 3], w[c * 3 + 1], w[c * 3 + 2]]);
      }
    }
    return out;
  }
}

// ---------- mesh ray cast (2D XZ grid, 4 m cells) ----------
class MeshCast {
  constructor(glb) {
    const C = 4, nodes = glb.nodes;
    let total = 0;
    for (let i = 0; i < nodes.length; i++) {
      const mesh = glb.json.meshes[nodes[i].mesh];
      for (const p of mesh.primitives) total += (p.indices !== undefined ? glb.json.accessors[p.indices].count : glb.json.accessors[p.attributes.POSITION].count) / 3 | 0;
    }
    this.count = total; this.T = new Float32Array(total * 9); this.N = new Float32Array(total * 3); this.NI = new Int32Array(total);
    let k = 0, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const out = [];
      glb.nodeTris(i, out);
      for (const t of out) {
        const o = k * 9;
        for (let j = 0; j < 9; j++) this.T[o + j] = t[j];
        const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2], vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz);
        if (nl > 1e-12) { nx /= nl; ny /= nl; nz /= nl; }
        this.N[k * 3] = nx; this.N[k * 3 + 1] = ny; this.N[k * 3 + 2] = nz; this.NI[k] = i;
        for (let j = 0; j < 3; j++) {
          const x = t[j * 3], z = t[j * 3 + 2];
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
        k++;
      }
    }
    this.CELL = C; this.gx0 = Math.floor(x0 / C) - 1; this.gz0 = Math.floor(z0 / C) - 1;
    this.gnx = Math.floor(x1 / C) - this.gx0 + 2; this.gnz = Math.floor(z1 / C) - this.gz0 + 2;
    this.cells = new Array(this.gnx * this.gnz);
    for (let i = 0; i < total; i++) {
      const o = i * 9;
      const ax = Math.min(this.T[o], this.T[o + 3], this.T[o + 6]), bx = Math.max(this.T[o], this.T[o + 3], this.T[o + 6]);
      const az = Math.min(this.T[o + 2], this.T[o + 5], this.T[o + 8]), bz = Math.max(this.T[o + 2], this.T[o + 5], this.T[o + 8]);
      for (let iz = Math.floor(az / C); iz <= Math.floor(bz / C); iz++) for (let ix = Math.floor(ax / C); ix <= Math.floor(bx / C); ix++) {
        const ci = (iz - this.gz0) * this.gnx + (ix - this.gx0);
        if (ci < 0 || ci >= this.cells.length) continue;
        (this.cells[ci] || (this.cells[ci] = [])).push(i);
      }
    }
    this.stamp = new Int32Array(total); this.stampId = 0;
  }
  cast(ox, oy, oz, dx, dy, dz, maxT) {
    const T = this.T, N = this.N, NI = this.NI, hits = [], C = this.CELL;
    const id = ++this.stampId, stamp = this.stamp;
    let ix = Math.floor(ox / C), iz = Math.floor(oz / C);
    const stepX = dx > 1e-12 ? 1 : dx < -1e-12 ? -1 : 0, stepZ = dz > 1e-12 ? 1 : dz < -1e-12 ? -1 : 0;
    const tDeltaX = stepX ? Math.abs(C / dx) : Infinity, tDeltaZ = stepZ ? Math.abs(C / dz) : Infinity;
    let tMaxX = stepX ? ((ix + (stepX > 0 ? 1 : 0)) * C - ox) / dx : Infinity;
    let tMaxZ = stepZ ? ((iz + (stepZ > 0 ? 1 : 0)) * C - oz) / dz : Infinity;
    if (tMaxX < 0) tMaxX = 0;
    let guard = 0;
    for (;;) {
      const ci = (iz - this.gz0) * this.gnx + (ix - this.gx0);
      if (ci >= 0 && ci < this.cells.length) {
        const arr = this.cells[ci];
        if (arr) for (let j = 0; j < arr.length; j++) {
          const i = arr[j];
          if (stamp[i] === id) continue; stamp[i] = id;
          const o = i * 9;
          const ax = T[o], ay = T[o + 1], az = T[o + 2], bx = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
          const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-10 && det < 1e-10) continue;
          const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az;
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < -1e-6 || u > 1 + 1e-6) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < -1e-6 || u + v > 1 + 1e-6) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (t <= 1e-4 || t > maxT) continue;
          hits.push({ t, tri: i, ny: N[i * 3 + 1], node: NI[i] });
        }
      }
      const tNext = Math.min(tMaxX, tMaxZ);
      if (tNext > maxT || (stepX === 0 && stepZ === 0) || ++guard > 4000) break;
      if (tMaxX <= tMaxZ) { tMaxX += tDeltaX; ix += stepX; } else { tMaxZ += tDeltaZ; iz += stepZ; }
    }
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }
}

// ---------- collision floor (walkable sets of <map>.collision.json) ----------
const colCache = new Map(), hitsCache = new Map();
function mapFile(mapId, ext) {
  const a = path.join(ROOT, "app/site/aim-maps", mapId + ext), b = path.join(ROOT, "base/aim-maps", mapId + ext);
  return fs.existsSync(a) ? a : fs.existsSync(b) ? b : null;
}
function collisionTris(mapId) {
  if (colCache.has(mapId)) return colCache.get(mapId);
  const col = JSON.parse(fs.readFileSync(mapFile(mapId, ".collision.json"), "utf8"));
  const names = (col.walkSets && col.walkSets.length ? col.walkSets : ["pawn"]).filter((n) => col.sets[n]);
  const out = [];
  for (const name of names) {
    const set = col.sets[name];
    if (!set) continue;
    for (let s = 0; s < set.count; s++) {
      const p = col.prims[set.prim[s]], m = set.m, c = s * 12;
      const V = p.pos, I = p.idx;
      const tv = (k) => {
        const b = k * 3, x = V[b], y = V[b + 1], z = V[b + 2];
        return [m[c] * x + m[c + 1] * y + m[c + 2] * z + m[c + 3], m[c + 4] * x + m[c + 5] * y + m[c + 6] * z + m[c + 7], m[c + 8] * x + m[c + 9] * y + m[c + 10] * z + m[c + 11]];
      };
      for (let i = 0; i + 2 < I.length; i += 3) out.push([tv(I[i]), tv(I[i + 1]), tv(I[i + 2])]);
    }
  }
  colCache.set(mapId, out);
  return out;
}
function hitsAt(mapId, x, z) {
  const k = mapId + "|" + Math.round(x * 100) + "|" + Math.round(z * 100);
  let v = hitsCache.get(k);
  if (v !== undefined) return v;
  v = []; const tris = collisionTris(mapId);
  for (const t of tris) {
    const [a, b, c] = t;
    const d1 = (x - b[0]) * (a[2] - b[2]) - (a[0] - b[0]) * (z - b[2]);
    const d2 = (x - c[0]) * (b[2] - c[2]) - (b[0] - c[0]) * (z - c[2]);
    const d3 = (x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2]);
    const neg = (d1 < -1e-9) || (d2 < -1e-9) || (d3 < -1e-9), pos = (d1 > 1e-9) || (d2 > 1e-9) || (d3 > 1e-9);
    if (neg && pos) continue;
    const den = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(den) < 1e-12) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / den;
    const v2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / den;
    v.push(u * a[1] + v2 * b[1] + (1 - u - v2) * c[1]);
  }
  v.sort((p, q) => p - q);
  hitsCache.set(k, v);
  return v;
}
function floorNear(mapId, x, z, y) {
  let best = null;
  for (const h of hitsAt(mapId, x, z)) if (Math.abs(h - y) <= 0.3 && (best === null || Math.abs(h - y) < Math.abs(best - y))) best = h;
  return best;
}
function edgeClear(mapId, x, y, z, maxR) {
  const has = (px, pz) => hitsAt(mapId, px, pz).some((h) => Math.abs(h - y) <= 0.3);
  for (let r = 0.25; r <= maxR; r += 0.25) {
    for (let a = 0; a < 32; a++) {
      const th = a / 32 * Math.PI * 2;
      if (!has(x + Math.cos(th) * r, z + Math.sin(th) * r)) return +(r - 0.25).toFixed(2);
    }
  }
  return maxR;
}

// wall-clip check of one spot: walkable eye points within 12 m on the same floor level, 0.5 m grid.
// Returns the worst visible poke (R - distance to the first wall-like surface) and where it happens.
function wallPoke(mapId, g, mc, wallLike, x, y, z) {
  const C = { x, y: y + LIFT, z };
  let worst = 0, pts = 0, node = "", at = null, have = 0;
  const n = Math.round(LEAK_R / STEP), c0 = Math.round(x / STEP), c1 = Math.round(z / STEP);
  for (let ix = c0 - n; ix <= c0 + n; ix++) for (let iz = c1 - n; iz <= c1 + n; iz++) {
    const gx = +(ix * STEP).toFixed(2), gz = +(iz * STEP).toFixed(2);
    const dxz = gx - x, dzz = gz - z;
    if (dxz * dxz + dzz * dzz > LEAK_R * LEAK_R) continue;
    const ys = hitsAt(mapId, gx, gz);
    if (!ys.length) continue;
    have++;
    let prev = null;
    for (const f of ys) {
      if (prev !== null && f - prev < 0.05) continue; prev = f;
      if (Math.abs(f - y) > 0.6) continue;
      const ey = f + EYE, D = Math.hypot(dxz, ey - C.y, dzz);
      if (D < R + 0.2) continue;
      const hits = mc.cast(C.x, C.y, C.z, dxz / D, (ey - C.y) / D, dzz / D, Math.min(D - 0.05, R));
      for (const h of hits) {
        if (h.t >= R || !wallLike(h)) continue;
        // what the eye sees: only the first surface hit on the ray matters
        if (h !== hits[0]) continue;
        const poke = R - h.t;
        if (poke > 1e-6) pts++;
        if (poke > worst) { worst = poke; node = g.nodes[h.node].name; at = [gx, +ey.toFixed(2), gz, +(f - y).toFixed(2)]; }
      }
    }
  }
  return { poke: +worst.toFixed(2), raw: worst, leaks: pts, node, at, floorHits: have };
}

// ---------- per-map check ----------
async function auditMap(mapId) {
  await MeshoptDecoder.ready;
  const glbFile = mapFile(mapId, ".glb");
  if (!glbFile) throw new Error("no GLB for " + mapId);
  const g = new MapGlb(glbFile), mc = new MeshCast(g);
  const wallLike = (h) => Math.abs(h.ny) < 0.5 && g.heights[h.node] >= 2.2;
  const rows = [];
  for (const [site, list] of Object.entries(SPECS[mapId].sites)) for (const [name, x, y, z] of list) {
    // collision floor hits on a 0.5 m grid around the spot (once per map)
    const fy = floorNear(mapId, x, z, y);
    const floorOk = fy !== null && Math.abs(fy - y) <= FLOOR_TOL;
    const edge = edgeClear(mapId, x, y, z, 4);
    const w = wallPoke(mapId, g, mc, wallLike, x, y, z);
    const pass = floorOk && edge >= EDGE_MIN && w.poke <= TOL;
    rows.push({ map: mapId, site, name, x, y, z, floorOk, edge, floorHits: w.floorHits, poke: w.poke, leaks: w.leaks, node: w.node, at: w.at, pass });
  }
  return rows;
}

// --ci: spots that still fail the edge or wall-clip check (26 Dec 2026 audit: no clean floor point near their
// callout). Each may be no worse than its budget here (edge = lowest allowed m, poke = highest allowed m; a field
// not given uses the normal limit); every other spot must pass all checks, and every spot must be on the floor.
// A KNOWN_BAD spot that is no longer in the list fails too (update this table).
const KNOWN_BAD = {
  "duality|A|A – Lamps": { poke: 0.59 },
  "duality|B|B – Elbow": { poke: 2.19 },
  "duality|B|B – Hall": { poke: 0.87 },
  "canyon|B|B Canteen": { poke: 0.72 },
  "plummet|A|A – Hall": { poke: 1.59 },
  "plummet|B|B – Side path": { poke: 1.83 },
  "pitt|A|A Secret": { poke: 3.56 },
  "pitt|B|B Tower": { edge: 0.25 },
  "pitt|B|B Tunnel": { poke: 3.37 },
};

// --near x,z: clean floor spots around a point (same check as the audit: floor ok, edge >= 1.5 m, wall clip poke <= 0.25 m)
if (nearArg) {
  const mapId = onlyMap;
  if (!mapId || !SPECS[mapId] && !ds.MAPS[mapId]) { console.error("audit-smokes: --near needs --map <mapId>"); process.exit(2); }
  const [nx, nz] = String(nearArg).split(",").map(Number);
  if (!Number.isFinite(nx) || !Number.isFinite(nz)) { console.error("audit-smokes: --near needs x,z"); process.exit(2); }
  await MeshoptDecoder.ready;
  const glbFile = mapFile(mapId, ".glb");
  if (!glbFile) throw new Error("no GLB for " + mapId);
  const g = new MapGlb(glbFile), mc = new MeshCast(g);
  const wallLike = (h) => Math.abs(h.ny) < 0.5 && g.heights[h.node] >= 2.2;
  // candidates in distance order: cheap checks first (floor + edge), the wall-clip check only until enough clean spots are found
  const cand = [];
  const n = Math.round(nearRadius / STEP), c0 = Math.round(nx / STEP), c1 = Math.round(nz / STEP);
  for (let ix = c0 - n; ix <= c0 + n; ix++) for (let iz = c1 - n; iz <= c1 + n; iz++) {
    const gx = +(ix * STEP).toFixed(2), gz = +(iz * STEP).toFixed(2);
    const dist = +Math.hypot(gx - nx, gz - nz).toFixed(2);
    if (dist > nearRadius) continue;
    let prev = null;
    for (const f of hitsAt(mapId, gx, gz)) {
      if (prev !== null && f - prev < 0.05) continue; prev = f;
      if (nearY !== null && Math.abs(f - nearY) > 0.3) continue;
      cand.push({ x: gx, y: +f.toFixed(2), z: gz, dist });
    }
  }
  cand.sort((a, b) => a.dist - b.dist || a.y - b.y);
  const out = [];
  let tested = 0;
  let cut = false;
  for (const c of cand) {
    if (out.length >= nearLimit) break;
    const edge = edgeClear(mapId, c.x, c.y, c.z, 4);
    if (edge < EDGE_MIN) continue;
    if (tested >= nearMax) { cut = true; break; }
    tested++;
    const w = wallPoke(mapId, g, mc, wallLike, c.x, c.y, c.z);
    if (w.poke > TOL) continue;
    out.push({ ...c, edge, poke: w.poke });
  }
  if (asJson) console.log(JSON.stringify(out));
  else {
    console.log(`${out.length} clean floor spots (nearest first) within ${nearRadius} m of (${nx},${nz})${nearY !== null ? ` on floor ${nearY}` : ""}; wall-clip checked ${tested}${cut ? " (stopped at max)" : ""}:`);
    for (const s of out) console.log(`  (${s.x}, ${s.y}, ${s.z})  dist ${s.dist}  edge ${s.edge}  poke ${s.poke}`);
  }
  process.exit(out.length ? 0 : 1);
}

const results = [];
let failed = 0;
for (const mapId of Object.keys(SPECS)) {
  if (onlyMap && mapId !== onlyMap) continue;
  const rows = await auditMap(mapId);
  for (const r of rows) { results.push(r); if (!r.pass) failed++; }
  if (!asJson && !ci) {
    console.log(`== ${mapId}`);
    for (const r of rows) {
      console.log(`${r.pass ? "ok  " : "FAIL"} ${(r.site + " " + r.name).padEnd(26)} (${r.x},${r.y},${r.z}) floor=${r.floorOk ? "ok" : "BAD"} edge=${r.edge}${r.edge < EDGE_MIN ? "!" : ""} wallClip poke=${r.poke}${r.poke > TOL ? "!" : ""} pts=${r.leaks}${r.node ? " " + r.node + " @" + r.at.join(",") : ""}`);
    }
  }
}
if (ci) {
  const bad = [], seen = new Set(), mapsRun = new Set(results.map((r) => r.map));
  for (const r of results) {
    const key = `${r.map}|${r.site}|${r.name}`;
    seen.add(key);
    const known = spotsFile ? {} : KNOWN_BAD[key] || {}, why = [];
    if (!r.floorOk) why.push("floor height BAD");
    if (r.edge < (known.edge ?? EDGE_MIN)) why.push(`edge ${r.edge} m < ${known.edge ?? EDGE_MIN} m`);
    if (r.poke > (known.poke ?? TOL)) why.push(`wall clip poke ${r.poke} m > ${known.poke ?? TOL} m`);
    if (why.length) bad.push(`${key} (${r.x},${r.y},${r.z}): ${why.join(", ")}`);
  }
  if (!spotsFile) for (const key of Object.keys(KNOWN_BAD)) if (mapsRun.has(key.split("|")[0]) && !seen.has(key)) bad.push(`${key}: in KNOWN_BAD but not in the spot list (update the table)`);
  const floorOk = results.filter((r) => r.floorOk).length, edgeOk = results.filter((r) => r.edge >= EDGE_MIN).length, wallOk = results.filter((r) => r.poke <= TOL).length;
  const known = Object.keys(KNOWN_BAD).filter((k) => mapsRun.has(k.split("|")[0])).length;
  console.log(`${results.length} smoke spots: floor height ok ${floorOk}/${results.length}; edge >= ${EDGE_MIN} m for ${edgeOk}/${results.length}; wall clip poke <= ${TOL} m for ${wallOk}/${results.length}; ${known} known spots with a budget.`);
  if (bad.length) {
    console.log(`\nSmoke spot audit FAILED (${bad.length}):`);
    for (const b of bad) console.log("  " + b);
    process.exit(1);
  }
  console.log("Smoke spot audit passed: every spot is on the floor and no spot is over its edge / wall-clip budget.");
  process.exit(0);
}
if (asJson) console.log(JSON.stringify(results, null, 1));
else console.log(`\n${results.length - failed}/${results.length} spots pass (floor ok, edge >= ${EDGE_MIN} m, wall clip poke <= ${TOL} m).`);
process.exit(failed ? 1 : 0);
