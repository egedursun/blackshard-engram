import type { BodyType, Build } from "../character/outfit";
import type { Bend, Hold } from "./fit";

export const BAKE = { ramp: 0.5 };

export type Channels = Record<string, number[]>;

export type Curve = { n: number; ch: Channels };

export type Table = { scale: number; moves: Record<string, { n: number; at: Record<string, Channels> }> };

let shipped: Table = { scale: 1, moves: {} };
let version = 0;

export function useBake(t: Table): void {
  shipped = t;
  version++;
}

export function bakeVersion(): number {
  return version;
}

export const ARM = ["L", "R"] as const;

export const LEG = ["kL", "kR"] as const;

export function curvesFor(body: BodyType, build: Build = "medium", from: Table = shipped): Map<string, Curve> {
  const out = new Map<string, Curve>();
  const key = `${body}:${build}`;
  for (const [id, m] of Object.entries(from.moves)) {
    const raw = m.at[key];
    if (!raw) continue;
    const ch: Channels = {};
    for (const [name, v] of Object.entries(raw)) ch[name] = v.map((x) => x / from.scale);
    out.set(id, { n: m.n, ch });
  }
  return out;
}

function width(name: string): number {
  return name === "L" || name === "R" ? 4 : name === "head" ? 2 : 1;
}

function sampled(v: number[], dim: number, n: number, s: number): number[] {
  const i = Math.floor(s);
  const u = s - i;
  const at = (k: number, d: number) => v[(((k % n) + n) % n) * dim + d];
  const out: number[] = [];
  for (let d = 0; d < dim; d++) {
    const p0 = at(i - 1, d);
    const p1 = at(i, d);
    const p2 = at(i + 1, d);
    const p3 = at(i + 2, d);
    out.push(u === 0 ? p1 : p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0))));
  }
  return out;
}

export function bendAt(c: Curve, ct: number, loop: number): Bend {
  const s = loop > 0 ? (ct / loop) * c.n : 0;
  const b: Bend = {};
  for (const [name, v] of Object.entries(c.ch)) {
    const x = sampled(v, width(name), c.n, s);
    if (name === "L" || name === "R") b[name] = { turn: x[0], slide: [x[1], x[2], x[3]] } as Hold;
    else if (name === "kL" || name === "kR" || name === "aL" || name === "aR") b[name] = x[0];
    else if (name === "head") b.head = [x[0], x[1]];
    else (b.drape ??= {})[name] = x[0];
  }
  return b;
}
