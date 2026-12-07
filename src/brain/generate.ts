import { BRAIN_META, CAT_POINTS, CAT_UNITS } from "./catalog";

export interface PointSet {
  P: Float32Array;
  N: Float32Array;
  D: Float32Array;
  C: Float32Array;
  R: Float32Array;
  T: Float32Array;
  O: Float32Array;
}

export interface Mesh {
  V: Float32Array;
  N: Float32Array;
  F: Uint16Array;
  SD: Int8Array[];
}

export interface BrainData {
  mesh: Mesh;
  cortex: PointSet;
  deep: PointSet;
}

export function decode(buffer: ArrayBuffer): Mesh & { D: Uint8Array; KIND: Uint8Array } {
  const { nv, nf, ncat } = BRAIN_META;
  const buf = new Uint8Array(buffer);
  let o = 0;
  const qv = new Int16Array(buffer, o, nv * 3);
  o += nv * 6;
  const F = new Uint16Array(buffer, o, nf * 3);
  o += nf * 6;
  const D = buf.subarray(o, o + nv);
  o += nv;
  const KIND = buf.subarray(o, o + nv);
  o += nv;
  const SD = Array.from({ length: ncat }, (_, j) => new Int8Array(buffer, o + j * nv, nv));
  const V = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    V[i * 3] = qv[i * 3] / 1e4;
    V[i * 3 + 1] = qv[i * 3 + 2] / 1e4 + 0.02;
    V[i * 3 + 2] = -qv[i * 3 + 1] / 1e4;
  }
  const N = new Float32Array(nv * 3);
  for (let t = 0; t < nf; t++) {
    const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
    const wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    N[a] += nx; N[a + 1] += ny; N[a + 2] += nz;
    N[b] += nx; N[b + 1] += ny; N[b + 2] += nz;
    N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
  }
  for (let i = 0; i < nv * 3; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
  }
  return { V, N, F, SD, D, KIND };
}

function alloc(n: number): PointSet {
  return { P: new Float32Array(n * 3), N: new Float32Array(n * 3), D: new Float32Array(n), C: new Float32Array(n), R: new Float32Array(n), T: new Float32Array(n), O: new Float32Array(n) };
}

export function generate(buffer: ArrayBuffer): BrainData {
  const { nf, ncat } = BRAIN_META;
  const { V, N, F, SD, D, KIND } = decode(buffer);
  const area = new Float32Array(nf);
  for (let t = 0; t < nf; t++) {
    const a = F[t * 3] * 3, b = F[t * 3 + 1] * 3, c = F[t * 3 + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
    const wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
    area[t] = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  }
  let seed = 0;
  const rnd = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const id = [0, 0, 0];
  const w = [0, 0, 0];
  const owner = () => {
    let best = -1, bv = -1e9, u = 0;
    for (let k = 0; k < ncat; k++) {
      const s = SD[k];
      const v = s[id[0]] * w[0] + s[id[1]] * w[1] + s[id[2]] * w[2];
      u += v / 254 + 0.5;
      if (v > bv) { bv = v; best = k; }
    }
    return u > 0.5 ? best : -1;
  };
  const total = CAT_POINTS.reduce((s, n) => s + n, 0);
  const out = alloc(total);
  const deepFlag = new Uint8Array(total);
  let at = 0;
  for (let cat = 1; cat <= ncat; cat++) {
    const j = cat - 1;
    seed = 20261202 + cat * 7919;
    const tris: number[] = [];
    for (let t = 0; t < nf; t++) if (SD[j][F[t * 3]] > -120 || SD[j][F[t * 3 + 1]] > -120 || SD[j][F[t * 3 + 2]] > -120) tris.push(t);
    const cum = new Float64Array(tris.length);
    let sum = 0;
    for (let i = 0; i < tris.length; i++) { sum += area[tris[i]]; cum[i] = sum; }
    const pick = () => {
      const r = rnd() * sum;
      let lo = 0, hi = tris.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
      return tris[lo];
    };
    const n = CAT_POINTS[cat];
    const units = CAT_UNITS[cat];
    for (let k = 0, guard = 0; k < n && guard < n * 80; guard++) {
      const t = pick();
      id[0] = F[t * 3]; id[1] = F[t * 3 + 1]; id[2] = F[t * 3 + 2];
      let r1 = rnd(), r2 = rnd();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      w[0] = 1 - r1 - r2; w[1] = r1; w[2] = r2;
      if (owner() !== j) continue;
      let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0, d = 0;
      for (let q3 = 0; q3 < 3; q3++) {
        const q = id[q3] * 3;
        x += V[q] * w[q3]; y += V[q + 1] * w[q3]; z += V[q + 2] * w[q3];
        nx += N[q] * w[q3]; ny += N[q + 1] * w[q3]; nz += N[q + 2] * w[q3];
        d += D[id[q3]] * w[q3];
      }
      let sx = 0, sy = 0, sz = 0;
      for (let q3 = 0; q3 < 3; q3++) {
        const q = id[q3] * 3;
        const dot = (x - V[q]) * N[q] + (y - V[q + 1]) * N[q + 1] + (z - V[q + 2]) * N[q + 2];
        sx += (x - dot * N[q]) * w[q3]; sy += (y - dot * N[q + 1]) * w[q3]; sz += (z - dot * N[q + 2]) * w[q3];
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      const p = at + k;
      out.P[p * 3] = x + (sx - x) * 0.7; out.P[p * 3 + 1] = y + (sy - y) * 0.7; out.P[p * 3 + 2] = z + (sz - z) * 0.7;
      out.N[p * 3] = nx / l; out.N[p * 3 + 1] = ny / l; out.N[p * 3 + 2] = nz / l;
      out.D[p] = d / 255;
      out.C[p] = cat;
      out.R[p] = rnd();
      out.T[p] = Math.floor((k * units) / n);
      out.O[p] = rnd();
      deepFlag[p] = KIND[id[0]] === 2 ? 1 : 0;
      k++;
    }
    at += n;
  }
  const split = (deep: number) => {
    let n = 0;
    for (let i = 0; i < total; i++) if (deepFlag[i] === deep && out.C[i] > 0) n++;
    const r = alloc(n);
    let k = 0;
    for (let i = 0; i < total; i++) {
      if (deepFlag[i] !== deep || out.C[i] <= 0) continue;
      r.P.set(out.P.subarray(i * 3, i * 3 + 3), k * 3);
      r.N.set(out.N.subarray(i * 3, i * 3 + 3), k * 3);
      r.D[k] = out.D[i]; r.C[k] = out.C[i]; r.R[k] = out.R[i]; r.T[k] = out.T[i]; r.O[k] = out.O[i];
      k++;
    }
    return r;
  };
  return { mesh: { V, N, F, SD }, cortex: split(0), deep: split(1) };
}
