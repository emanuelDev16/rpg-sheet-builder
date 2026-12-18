import type { DiceVisualSides } from '../../core/diceVisualEvent';

export type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number];
type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

interface PolyFace3D {
  indices: readonly number[]; normal: Vec3; center: Vec3; textCenter: Vec3; u: Vec3; v: Vec3; fontScale: number;
}
export interface PolyMesh3D {
  sides: DiceVisualSides; vertices: readonly Vec3[]; faces: readonly PolyFace3D[]; scale: number;
}

export const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale3 = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];

export function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len > 1e-8 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 0, 1];
}

export function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function seededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function quatFromAxisAngle(axis: Vec3, rad: number): Quat {
  const [ax, ay, az] = norm3(axis); const half = rad * 0.5; const s = Math.sin(half);
  return [ax * s, ay * s, az * s, Math.cos(half)];
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a; const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatToMat3(q: Quat): Mat3 {
  const [x, y, z, w] = q;
  const xx = x * x; const yy = y * y; const zz = z * z;
  const xy = x * y; const xz = x * z; const yz = y * z;
  const wx = w * x; const wy = w * y; const wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy),
    2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy),
  ];
}

export const mulMat3Vec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

function faceBasis(verts: readonly Vec3[], idx: readonly number[], isQuad: boolean): { center: Vec3; normal: Vec3; u: Vec3; v: Vec3 } {
  let cx = 0; let cy = 0; let cz = 0;
  for (const i of idx) { cx += verts[i][0]; cy += verts[i][1]; cz += verts[i][2]; }
  const center: Vec3 = [cx / idx.length, cy / idx.length, cz / idx.length];
  const n = norm3(cross3(sub3(verts[idx[1]], verts[idx[0]]), sub3(verts[idx[2]], verts[idx[0]])));
  const refPt = isQuad ? scale3(add3(verts[idx[0]], verts[idx[1]]), 0.5) : verts[idx[0]];
  const rawV = sub3(refPt, center);
  const v = norm3(sub3(rawV, scale3(n, dot3(rawV, n))));
  return { center, normal: n, u: norm3(cross3(v, n)), v };
}

function buildIcosahedron(): { verts: Vec3[]; faces: number[][] } {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw: Vec3[] = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const verts = raw.map(norm3);
  const edgeLen = 2 / Math.sqrt(1 + phi * phi);
  const faces: number[][] = [];
  for (let i = 0; i < 12; i += 1) {
    for (let j = i + 1; j < 12; j += 1) {
      if (Math.abs(Math.hypot(...sub3(verts[i], verts[j])) - edgeLen) > 0.05) continue;
      for (let k = j + 1; k < 12; k += 1) {
        if (Math.abs(Math.hypot(...sub3(verts[i], verts[k])) - edgeLen) <= 0.05 && Math.abs(Math.hypot(...sub3(verts[j], verts[k])) - edgeLen) <= 0.05) {
          faces.push([i, j, k]);
        }
      }
    }
  }
  return { verts, faces };
}

function buildRawPolyhedron(sides: DiceVisualSides): { verts: Vec3[]; faces: number[][]; scale: number; fontScale: number } {
  if (sides === 4) {
    const raw: Vec3[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
    return { verts: raw.map(norm3), faces: [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]], scale: 1.18, fontScale: 0.68 };
  }
  if (sides === 6) {
    const verts: Vec3[] = [];
    for (const z of [1, -1]) for (const y of [1, -1]) for (const x of [-1, 1]) verts.push(norm3([x, y, z]));
    return { verts, faces: [[2, 3, 1, 0], [4, 5, 7, 6], [2, 0, 4, 6], [3, 7, 5, 1], [0, 1, 5, 4], [2, 6, 7, 3]], scale: 1.24, fontScale: 0.78 };
  }
  if (sides === 8) {
    const verts: Vec3[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, -1, 0]];
    return { verts, faces: [[0, 2, 1], [0, 1, 4], [0, 4, 3], [0, 3, 2], [5, 1, 2], [5, 4, 1], [5, 3, 4], [5, 2, 3]], scale: 1.08, fontScale: 0.56 };
  }
  if (sides === 10) {
    const c = Math.cos(Math.PI / 5); const h = (1 - c) / (1 + c); const rr = Math.sqrt(1 - h * h);
    const verts: Vec3[] = [[0, 0, 1], [0, 0, -1]];
    for (let k = 0; k < 10; k += 1) { const a = (k * Math.PI) / 5; verts.push([rr * Math.cos(a), rr * Math.sin(a), k % 2 === 0 ? h : -h]); }
    const faces: number[][] = [];
    for (let i = 0; i < 5; i += 1) {
      const a = 2 + i * 2; const b = 2 + i * 2 + 1; const d = 2 + ((i * 2 + 2) % 10); const e = 2 + ((i * 2 + 3) % 10);
      faces.push([0, a, b, d], [1, e, d, b]);
    }
    return { verts, faces, scale: 1.08, fontScale: 0.48 };
  }
  const ico = buildIcosahedron();
  if (sides === 20) return { verts: ico.verts, faces: ico.faces, scale: 1.06, fontScale: 0.34 };
  const dualVerts = ico.faces.map((f) => norm3(add3(add3(ico.verts[f[0]], ico.verts[f[1]]), ico.verts[f[2]])));
  const dualFaces = ico.verts.map((n, vi) => {
    const inc = ico.faces.map((f, fi) => (f.includes(vi) ? fi : -1)).filter((fi) => fi >= 0);
    const u = norm3(cross3(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n));
    const v = norm3(cross3(n, u));
    return inc.sort((a, b) => Math.atan2(dot3(dualVerts[a], v), dot3(dualVerts[a], u)) - Math.atan2(dot3(dualVerts[b], v), dot3(dualVerts[b], u)));
  });
  return { verts: dualVerts, faces: dualFaces, scale: 1.06, fontScale: 0.44 };
}

const MESH_CACHE = new Map<DiceVisualSides, PolyMesh3D>();

export function getPolyMesh(sides: DiceVisualSides): PolyMesh3D {
  const cached = MESH_CACHE.get(sides);
  if (cached) return cached;
  const raw = buildRawPolyhedron(sides);
  const oriented = raw.faces.map((idx) => {
    const fb = faceBasis(raw.verts, idx, sides === 6);
    return dot3(fb.normal, fb.center) < 0 ? [idx[0], ...idx.slice(1).reverse()] : idx;
  });
  const b0 = faceBasis(raw.verts, oriented[0], sides === 6);
  const rot0: Mat3 = [b0.u[0], b0.u[1], b0.u[2], b0.v[0], b0.v[1], b0.v[2], b0.normal[0], b0.normal[1], b0.normal[2]];
  const vertices = raw.verts.map((vt) => mulMat3Vec(rot0, vt));
  const faces: PolyFace3D[] = oriented.map((indices) => {
    const { center, normal, u, v } = faceBasis(vertices, indices, sides === 6);
    const textCenter: Vec3 = sides === 10
      ? add3(add3(scale3(vertices[indices[0]], 0.24), scale3(vertices[indices[1]], 0.3)), add3(scale3(vertices[indices[2]], 0.16), scale3(vertices[indices[3]], 0.3)))
      : center;
    return { indices, normal, center, textCenter, u, v, fontScale: raw.fontScale };
  });
  const mesh: PolyMesh3D = { sides, vertices, faces, scale: raw.scale };
  MESH_CACHE.set(sides, mesh);
  return mesh;
}
