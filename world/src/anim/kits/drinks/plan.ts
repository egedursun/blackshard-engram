import type { Vec3 } from "../../../character/pose";
import type { Held } from "../../frame";
import type { Frame } from "../../frame";
import type { Aim, Grip } from "../../face";
import { fillKind, PALM_GAP, strawTip, TOOL, VESSEL, vesselOrigin, vesselTop } from "../../../fx/props/beverages";
import type { Vessel } from "../../../items/beverages";
import { prepFrame, sampleAt, type Beat, type PropIn, type Root } from "../bar/common";
import { clamp01, smooth } from "../private/util";

export type Standing = { kind: string; at: Vec3; o: number; s: number; fill?: number; yaw?: number; jitter?: number };

export type DBeat = Beat & { props: Standing[]; pulse: number };

export type Scene = Map<string, Standing>;

export class Plan {
  beats: DBeat[] = [];
  scene: Scene = new Map();
  pulse = 0;
  root: Root | null = null;

  beat(b: Beat, edit?: (s: Scene) => void): this {
    edit?.(this.scene);
    if (b.root) this.root = b.root;
    this.beats.push({ ...b, props: [...this.scene.values()].map((x) => ({ ...x })), pulse: this.pulse });
    return this;
  }
}

export function handled(v: Vessel): boolean {
  return VESSEL[v].handle !== undefined;
}

export function vesselGrip(v: Vessel): Grip {
  const d = VESSEL[v];
  const o = vesselOrigin(v);
  const rel = (p: Vec3): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  if (d.straw) return { tip: rel(strawTip(d)), axis: [0, 1, 0], up: [0, 0, -1], grip: [0, 0, 0] };
  if (d.handle) return { tip: rel([0, d.h, -d.rim]), axis: [0, 1, 0], up: [-1, 0, 0], grip: [0, 0, 0] };
  return { tip: rel([0, vesselTop(v), -d.rim]), axis: [0, 1, 0], up: [0, 0, -1], grip: [0, 0, 0] };
}

export const LIPS = {
  glass: { point: "mouth", axis: [0.3, 0.66, -0.69], up: [0.5, 0, -1] } as Aim,
  straw: { point: "mouth", axis: [0.12, 0.82, -0.57], up: [0.5, 0, -1] } as Aim,
  spout: { point: "mouth", axis: [0.3, 0.6, -0.74], up: [0.5, 0, -1] } as Aim,
  cup: { point: "mouth", axis: [0, 0.7, -0.7], up: [-1, 0, 0] } as Aim,
};

export function lipsOf(v: Vessel): Aim {
  const d = VESSEL[v];
  if (d.straw) return LIPS.straw;
  if (d.handle) return LIPS.cup;
  if (v === "sport" || v === "shaker") return LIPS.spout;
  return LIPS.glass;
}


export function handOn(at: Vec3, v: Vessel, heading: number): Vec3 {
  return offsetBy(at, vesselOrigin(v), heading);
}

export function offsetBy(at: Vec3, g: Vec3, heading: number): Vec3 {
  const r: Vec3 = [-Math.cos(heading), 0, Math.sin(heading)];
  const f: Vec3 = [Math.sin(heading), 0, Math.cos(heading)];
  return [at[0] - r[0] * g[0] + f[0] * g[2], at[1] + g[1], at[2] - r[2] * g[0] + f[2] * g[2]];
}

export type Tool = Exclude<keyof typeof TOOL, "base">;

export function toolGrip(t: Tool): Grip {
  const T = TOOL[t] as { grip: number; lip?: number; h?: number; len?: number; r?: number; w?: number };
  const top = T.lip ?? T.h ?? T.len ?? 0.1;
  const r = T.r ?? (T.w !== undefined ? T.w / 2 : 0);
  return { tip: [0, top, 0], axis: [0, 1, 0], up: [0, 0, -1], grip: [0, T.grip, r > 0 ? -(r + PALM_GAP) : 0] };
}

export function toolIn(kind: string, t: Tool, tilt = 0): PropIn {
  return { kind, grip: toolGrip(t), tilt };
}

export function vesselIn(kind: string, v: Vessel, tilt = 0): PropIn {
  return { kind, grip: vesselGrip(v), tilt };
}

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function standingHeld(p: Standing, heading: number, id: string | null, time: number, vessel: Vessel | null = null): Held {
  const kind = p.fill !== undefined && id ? fillKind(id, p.fill) : p.kind;
  const j = p.jitter ? p.jitter * Math.sin(time * 70) : 0;
  const o = vessel ? vesselOrigin(vessel).map((x) => x * p.s) as Vec3 : null;
  const at = o ? offsetBy(p.at, o, p.yaw ?? heading) : p.at;
  return { kind, hand: null, opacity: p.o, at: [at[0] + j, at[1], at[2] + j * 0.6], rot: [0, (p.yaw ?? 0) - heading, 0], scale: p.s };
}

export function propsAt(beats: DBeat[], t: number): { list: Standing[]; pulse: number } {
  const sm = sampleAt(beats, t);
  const cur = beats[sm.beat];
  const prev = sm.beat > 0 ? beats[sm.beat - 1] : cur;
  const q = smooth(clamp01(sm.k));
  const list = cur.props.map((p) => {
    const was = prev.props.find((x) => x.kind === p.kind);
    if (!was) return p;
    return {
      ...p,
      at: lerp(was.at, p.at, q),
      o: was.o + (p.o - was.o) * q,
      s: was.s + (p.s - was.s) * q,
      fill: p.fill !== undefined && was.fill !== undefined ? was.fill + (p.fill - was.fill) * clamp01(sm.k) : p.fill,
    };
  });
  return { list, pulse: prev.pulse + (cur.pulse - prev.pulse) * q };
}

export function planFrame(beats: DBeat[], t: number, id: string, time = t, vessel: Vessel | null = null): Frame {
  const f = prepFrame(beats, t);
  const { list } = propsAt(beats, t);
  for (const p of list) {
    if (p.o <= 0.005) continue;
    // The drink's own glass, full or at a level (a glass put back after some sips).
    const mine = p.kind === `bev.${id}` || p.kind.startsWith(`bev.${id}.f`);
    f.held.push(standingHeld(p, f.heading, p.fill !== undefined ? id : null, time, mine ? vessel : null));
  }
  return f;
}
