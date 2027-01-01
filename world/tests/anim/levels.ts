import * as THREE from "three";
import type { ActorFrame } from "../../src/anim/actor";
import { rootMatrix, type Held } from "../../src/anim/frame";
import type { Live, MoveDef } from "../../src/anim/kits/types";
import { LID_TINT } from "../../src/anim/kits/cooking/scene";
import { spot } from "../../src/anim/spots";
import { heldMatrix } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { buildProp } from "../../src/fx/props";
import { itemsFor, runFor } from "./harness";
import { LIQUID_PART, meshesOf } from "./liquid";
import { boxOf, hitsAlong, isDrink } from "./mouth";
import { faceOf } from "./contact";

// The liquid-level walk shared by the vessel gate (tests/anim/vessels.test.ts): every frame of a move, every vessel in
// it (held props with their drink in them, liquids placed into a vessel), how deep its drink stands, where its mouth
// is, whether a stream is pouring and from what into what, and whether the vessel is at the drinker's lips.

export const LEVELS = {
  fps: 10,
  loops: 4,
  // A stream shown at least this much is pouring.
  stream: 0.3,
  // A vessel at least this much shown is in the frame.
  shown: 0.5,
  // A vessel's mouth this close to the head is at the lips.
  lips: 0.12,
  // A sip tips the vessel at least this much (radians).
  sipTilt: 0.25,
  // How far from a stream's foot (across) the vessel it pours into may be, and from its top the vessel it pours out of.
  into: 0.09,
  from: 0.09,
  // Depth changes smaller than this are noise (a crossfade, a level step's rounding).
  eps: 0.0015,
  // A placed liquid thinner than this (by its Held.scale) is a stream.
  thin: 0.3,
};

// The liquids drawn on their own and placed into the vessel under them, by the vessel's prop kinds.
export const PLACED: Record<string, RegExp> = {
  "kamp.liquid": /^kamp\.cup$/,
  "kamp.brew": /^kamp\.cezve$/,
  "kamp.jug.liquid": /^kamp\.jug$/,
  "kamp.lidcup.liquid": /^kamp\.lidcup$/,
  "cook.liquid": /^cook\.(pot|pan|grill_pan|deep_bowl|bowl)$/,
};

// The live liquids (a part of an item, not held) and the containers they stand in (tests/anim/liquids.test.ts LIVE).
export const LIVE_LIQUIDS = ["fx.wine.fill", "synth.water", "fx.coffee", "fx.cup.fill"];
export const LIVE_STREAM = /^fx\.[a-z_.]*(stream|pour)$/;

// `tilt`: the angle of its axis from the vertical (a vessel pouring is tipped; one poured into stands upright).
export type Vessel = { key: string; kind: string; depth: number; mouth: THREE.Vector3; held: boolean; closed?: boolean; tilt: number };

// Vessels poured into whose drink is never seen, each with its reason: their level is not checked.
export const CLOSED: [RegExp, string][] = [
  [/^bev\.teapot$/, "the teapot: the tea brews under its lid, the hot water poured in through the lid's opening"],
];

// Hosts whose placed drink was seen standing over their rim (boundProblems reads it).
const over = new Set<string>();
export type Stream = { top: THREE.Vector3; foot: THREE.Vector3; kind: string };
export type Sample = { t: number; vessels: Vessel[]; streams: Stream[]; head: THREE.Vector3 };

type Info = { fill: boolean; depth: number; floor: number; top: number; mouth: THREE.Vector3; stream: boolean };

const infos = new Map<string, Info>();

const I = new THREE.Matrix4();

// A held prop's own drink (static per kind: the kinds step the level), its mouth (the top of the vessel over the
// drink's middle) and whether it is a stream.
export function infoOf(kind: string): Info {
  let i = infos.get(kind);
  if (i) return i;
  const o = buildProp(kind);
  o.updateMatrixWorld(true);
  const all = meshesOf(o, () => true);
  const drink = meshesOf(o, (m) => LIQUID_PART.test(m.name));
  const box = boxOf(all, I);
  const d = drink.length ? boxOf(drink, I) : null;
  const centre = d ? d.getCenter(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
  const walls = all.filter((m) => !isDrink(m));
  const top = walls.length ? boxOf(walls, I).max.y : box.max.y;
  // The drink's depth is its surface over the vessel's floor under it (a drink drawn as a thin disc at its surface
  // still has its level), the floor the highest piece of the vessel under the drink's middle.
  let floor = d ? d.min.y : 0;
  if (d) {
    const under = hitsAlong(walls, I, new THREE.Ray(new THREE.Vector3(centre.x, d.min.y + 1e-4, centre.z), new THREE.Vector3(0, -1, 0)))[0];
    if (under) floor = under.point.y;
  }
  i = { fill: !!d, depth: d ? d.max.y - floor : 0, floor, top, mouth: new THREE.Vector3(centre.x, top, centre.z), stream: all.some((m) => m.name === "prop.stream") };
  infos.set(kind, i);
  return i;
}

export function family(kind: string): string {
  return kind.replace(/\.[fbd]\d+$/, "");
}

function standing(h: Held): boolean {
  return !!PLACED[h.kind] && (h.scale ?? 1) >= LEVELS.thin && !(h.kind === "cook.liquid" && h.tint === LID_TINT);
}

function streamLike(h: Held): boolean {
  return (!!PLACED[h.kind] && (h.scale ?? 1) < LEVELS.thin) || infoOf(h.kind).stream;
}

function worldBox(kind: string, m: THREE.Matrix4): THREE.Box3 {
  const o = buildProp(kind);
  o.matrixAutoUpdate = false;
  o.matrix.copy(m);
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
}

const hosts = new Map<string, Info>();

function hostInfo(kind: string): Info {
  return hosts.get(kind) ?? (hosts.set(kind, infoOf(kind)), infoOf(kind));
}

// Every vessel in a frame with the depth of its drink.
export function vesselsOf(af: ActorFrame): Vessel[] {
  const out: Vessel[] = [];
  const shown = af.held.filter((h) => h.opacity >= LEVELS.shown);
  // The placed liquids, each into the nearest vessel it is placed in.
  const placedDepth = new Map<Held, number>();
  const placedFloor = new Map<Held, number>();
  const placedTop = new Map<Held, number>();
  for (const h of af.held) {
    if (!standing(h) || h.opacity < 0.05) continue;
    const at = new THREE.Vector3().setFromMatrixPosition(heldMatrix(af, h));
    const host = shown.filter((c) => PLACED[h.kind].test(c.kind)).sort((a, b) => new THREE.Vector3().setFromMatrixPosition(heldMatrix(af, a)).distanceTo(at) - new THREE.Vector3().setFromMatrixPosition(heldMatrix(af, b)).distanceTo(at))[0];
    if (!host) continue;
    // The liquid's height in the vessel's frame: its depth along the vessel's axis.
    const o = buildProp(h.kind);
    o.matrixAutoUpdate = false;
    o.matrix.copy(heldMatrix(af, h));
    o.updateMatrixWorld(true);
    const b = boxOf(meshesOf(o, () => true), heldMatrix(af, host));
    const depth = Math.max(placedDepth.get(host) ?? 0, b.max.y - Math.min(b.min.y, placedFloor.get(host) ?? Infinity)) * Math.min(1, h.opacity / 0.5);
    placedFloor.set(host, Math.min(b.min.y, placedFloor.get(host) ?? Infinity));
    placedTop.set(host, Math.max(b.max.y, placedTop.get(host) ?? -Infinity));
    placedDepth.set(host, depth);
  }
  const count = new Map<string, number>();
  for (const h of shown) {
    if (standing(h) || streamLike(h)) continue;
    const i = infoOf(h.kind);
    const isHost = Object.values(PLACED).some((r) => r.test(h.kind));
    const closed = CLOSED.some(([r]) => r.test(h.kind));
    if (!i.fill && !isHost && !EMPTY.test(h.kind) && !closed) continue;
    const m = heldMatrix(af, h);
    const f = family(h.kind);
    const n = count.get(f) ?? 0;
    count.set(f, n + 1);
    const depth = i.fill ? i.depth : (placedDepth.get(h) ?? 0);
    if (isHost && placedTop.has(h) && placedTop.get(h)! > hostInfo(h.kind).top + 1e-4) over.add(h.kind);
    out.push({ key: `${f}#${n}`, kind: h.kind, depth, mouth: (isHost && !i.fill ? new THREE.Vector3(0, hostInfo(h.kind).top, 0) : i.mouth.clone()).applyMatrix4(m), held: true, closed, tilt: new THREE.Vector3(0, 1, 0).transformDirection(m).angleTo(new THREE.Vector3(0, 1, 0)) });
  }
  return out;
}

// Empty vessels a drink is poured into (the same family full has its drink in it).
export const EMPTY = /^(bev\.vessel\.|bar\.glass\.|park\.cup$|kamp\.cup$|kamp\.cezve$|wine_glass(\.[a-z_]+)?\.f0$|tall_glass\.f0$)/;

export function streamsOf(af: ActorFrame, live: Live | null): Stream[] {
  const out: Stream[] = [];
  for (const h of af.held) {
    if (h.opacity < LEVELS.stream || !streamLike(h)) continue;
    const b = worldBox(h.kind, heldMatrix(af, h));
    const c = b.getCenter(new THREE.Vector3());
    out.push({ top: new THREE.Vector3(c.x, b.max.y, c.z), foot: new THREE.Vector3(c.x, b.min.y, c.z), kind: h.kind });
  }
  if (live) {
    live.root.updateMatrixWorld(true);
    live.root.traverse((o) => {
      if (!LIVE_STREAM.test(o.name) || !seen(o)) return;
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) return;
      const c = b.getCenter(new THREE.Vector3());
      out.push({ top: new THREE.Vector3(c.x, b.max.y, c.z), foot: new THREE.Vector3(c.x, b.min.y, c.z), kind: o.name });
    });
  }
  return out;
}

function seen(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) {
    if (!q.visible) return false;
    if (q.scale.x * q.scale.y * q.scale.z < 1e-9) return false;
  }
  return true;
}

// The live liquids of the item as vessels (the coffee machine's cup, the wine corner's glass): their depth is their
// height in the world.
function liveVessels(live: Live | null): Vessel[] {
  if (!live) return [];
  const out: Vessel[] = [];
  live.root.updateMatrixWorld(true);
  for (const name of LIVE_LIQUIDS)
    for (const p of live.parts(name).filter((x) => x.name === name)) {
      // A live liquid not shown is not a vessel in the frame.
      if (!seen(p)) continue;
      // A live liquid's level is its surface's height (a fill drawn as a disc rises; a column grows).
      const b = new THREE.Box3().setFromObject(p);
      out.push({ key: `live:${name}`, kind: name, depth: b.isEmpty() ? 0 : b.max.y, mouth: new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2), held: false, tilt: 0 });
    }
  return out;
}

// The drinker's mouth: the rig's mouth, carried by the head joint.
let mouthLocal: THREE.Vector3 | null = null;

function mouthOffset(): THREE.Vector3 {
  if (mouthLocal) return mouthLocal;
  const f = faceOf("male");
  f.rig.root.updateMatrixWorld(true);
  const head = f.rig.joints.head.matrixWorld.clone().invert();
  const root = f.rig.root.matrixWorld.clone().invert();
  void root;
  mouthLocal = new THREE.Vector3().setFromMatrixPosition(f.mouth.matrixWorld).applyMatrix4(head);
  return mouthLocal;
}

export function headOf(af: ActorFrame): THREE.Vector3 {
  return mouthOffset().clone().applyMatrix4(af.skeleton.head).applyMatrix4(rootMatrix(af.x, af.y, af.heading, af.rootY));
}

const lives = new Map<string, Live>();

function liveFor(item: string): Live {
  let l = lives.get(item);
  if (!l) {
    l = buildLive(spot(item).place);
    lives.set(item, l);
  }
  return l;
}

function hasLive(live: Live): boolean {
  let any = false;
  live.root.traverse((o) => {
    if (LIVE_STREAM.test(o.name) || LIVE_LIQUIDS.includes(o.name)) any = true;
  });
  return any;
}

// The whole walk of a move: every LEVELS.fps-th of a second, through LEVELS.loops loops and the exit.
export function walkLevels(m: MoveDef): Sample[] {
  over.clear();
  const item = itemsFor(m)[0];
  const run = runFor(m, item, { loops: LEVELS.loops });
  const live = item ? liveFor(item) : null;
  const watch = live && hasLive(live) ? live : null;
  const out: Sample[] = [];
  for (let t = 0; t <= run.end; t += 1 / LEVELS.fps) {
    const af = run.actor.at(t);
    if (watch) {
      const s = af.items.find((x) => x.id === watch.id);
      if (s) watch.update(s);
    }
    out.push({ t, vessels: [...vesselsOf(af), ...liveVessels(watch)], streams: streamsOf(af, watch), head: headOf(af) });
  }
  return out;
}

// ---- the checks ----------------------------------------------------------------------------------------------

function near(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

type Span = { from: number; to: number };

function spans(samples: Sample[], on: (s: Sample) => boolean): Span[] {
  const out: Span[] = [];
  let open = -1;
  samples.forEach((s, i) => {
    if (on(s) && open < 0) open = i;
    if (!on(s) && open >= 0) {
      out.push({ from: open, to: i - 1 });
      open = -1;
    }
  });
  if (open >= 0) out.push({ from: open, to: samples.length - 1 });
  return out;
}

function merged(list: Span[], gap: number): Span[] {
  const out: Span[] = [];
  for (const sp of list) {
    const last = out[out.length - 1];
    if (last && sp.from - last.to <= gap) last.to = sp.to;
    else out.push({ ...sp });
  }
  return out;
}

function depthOf(s: Sample | undefined, key: string): number | null {
  const v = s?.vessels.find((x) => x.key === key);
  return v ? v.depth : null;
}

function series(samples: Sample[], key: string, from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = Math.max(0, from); i <= Math.min(samples.length - 1, to); i++) {
    const d = depthOf(samples[i], key);
    if (d !== null) out.push(d);
  }
  return out;
}

function mode(keys: string[]): string | null {
  const n = new Map<string, number>();
  for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const AFTER = Math.round(0.5 * LEVELS.fps);

// The vessel a stream pours into (the nearest mouth under its foot) and the one it pours out of (the nearest other
// mouth to its top).
// (the vessel it pours out of: tipped, its mouth nearest the stream's top; the vessel it pours into: upright, its
// mouth nearest the stream's foot across).
export const TIPPED = 0.6;

function pairOf(s: Sample, st: Stream): { into: Vessel | null; from: Vessel | null } {
  const from = s.vessels.filter((v) => v.held && v.tilt > TIPPED && v.mouth.distanceTo(st.top) <= LEVELS.from + 0.06).sort((a, b) => a.mouth.distanceTo(st.top) - b.mouth.distanceTo(st.top))[0] ?? null;
  const into = s.vessels.filter((v) => v.key !== from?.key && v.tilt <= TIPPED && near(v.mouth, st.foot) <= LEVELS.into && v.mouth.y >= st.foot.y - 0.06).sort((a, b) => near(a.mouth, st.foot) - near(b.mouth, st.foot))[0] ?? null;
  return { into, from };
}

export function pourProblems(id: string, samples: Sample[]): string[] {
  const out: string[] = [];
  for (const sp of spans(samples, (s) => s.streams.length > 0)) {
    const t0 = samples[sp.from].t;
    const into: string[] = [];
    const from: string[] = [];
    for (let i = sp.from; i <= sp.to; i++) {
      const s = samples[i];
      for (const st of s.streams) {
        const p = pairOf(s, st);
        if (p.into) into.push(p.into.key);
        if (p.from) from.push(p.from.key);
      }
    }
    const r = mode(into);
    const rv = samples.slice(sp.from, sp.to + 1).flatMap((x) => x.vessels).find((v) => v.key === r);
    if (rv?.closed) continue;
    if (!r) {
      out.push(`${id} at ${t0.toFixed(1)} s: a stream pours into no vessel`);
      continue;
    }
    const rs = series(samples, r, sp.from - 1, sp.to + AFTER);
    if (rs.length >= 2) {
      if (rs[rs.length - 1] - rs[0] < LEVELS.eps) out.push(`${id} at ${t0.toFixed(1)} s: the pour into ${r} does not raise its level (${rs[0].toFixed(3)} → ${rs[rs.length - 1].toFixed(3)} m)`);
      for (let i = 1; i < rs.length; i++)
        if (rs[i] < rs[i - 1] - LEVELS.eps) {
          out.push(`${id} at ${t0.toFixed(1)} s: ${r}'s level falls while it is poured into (${rs[i - 1].toFixed(3)} → ${rs[i].toFixed(3)} m)`);
          break;
        }
    }
    const f = mode(from);
    if (f) {
      const fs = series(samples, f, sp.from - 1, sp.to + AFTER);
      if (fs.length >= 2 && Math.max(...fs) > LEVELS.eps) {
        if (fs[0] - fs[fs.length - 1] < LEVELS.eps) out.push(`${id} at ${t0.toFixed(1)} s: ${f} pours but its own drink does not go down (${fs[0].toFixed(3)} → ${fs[fs.length - 1].toFixed(3)} m)`);
        for (let i = 1; i < fs.length; i++)
          if (fs[i] > fs[i - 1] + LEVELS.eps) {
            out.push(`${id} at ${t0.toFixed(1)} s: ${f}'s level rises while it pours (${fs[i - 1].toFixed(3)} → ${fs[i].toFixed(3)} m)`);
            break;
          }
      }
    }
  }
  return out;
}

// (c) Each sip lowers the level (a vessel at the lips with drink in it comes away with less), and by the end of the
// drink the vessel is empty or near it: at most NEAR_EMPTY of the fullest it was.
export const NEAR_EMPTY = 0.35;

export function sipProblems(id: string, samples: Sample[], skip: (kind: string) => boolean = () => false): string[] {
  const out: string[] = [];
  // A vessel that pours (the jug, the bottle) is poured from, not drunk from.
  const pourers = new Set<string>();
  for (const s of samples)
    for (const st of s.streams) {
      const src = pairOf(s, st).from;
      if (src) pourers.add(src.key);
    }
  const keys = new Set(samples.flatMap((s) => s.vessels.filter((v) => v.held && !skip(v.kind) && !pourers.has(v.key)).map((v) => v.key)));
  for (const key of keys) {
    const atLips = (s: Sample) => {
      const v = s.vessels.find((x) => x.key === key);
      // At the lips and tipped to them: a cup held up to the nose to smell it is not a sip.
      return !!v && v.mouth.distanceTo(s.head) <= LEVELS.lips && v.tilt > LEVELS.sipTilt && s.streams.length === 0;
    };
    // One sip: at the lips for a few frames, a brief easing of the tip within it (under half a second) still one sip.
    const sips = merged(spans(samples, atLips), Math.round(0.5 * LEVELS.fps)).filter((sp) => sp.to - sp.from >= 2);
    if (!sips.length) continue;
    const all = series(samples, key, 0, samples.length - 1);
    const peak = Math.max(...all);
    if (peak <= LEVELS.eps) continue;
    // Each sip's level just before it, and just before the next (or at the end): a sip has lowered the level once
    // the next one starts lower (a level step may land a moment after the cup leaves the lips).
    const pre = (i: number) => series(samples, key, sips[i].from - 2, sips[i].from).at(0);
    // A glass filled again between two sips (a stream into it: a shot poured for each round) is not the sip: the
    // level the sip left is the lowest before that pour, and a glass drunk to nothing (its drink gone) left none.
    const pours = spans(samples, (s) => s.streams.some((st) => pairOf(s, st).into?.key === key));
    const refilled = (i: number) => pours.find((p) => p.from > sips[i].to && (i + 1 >= sips.length || p.from < sips[i + 1].from));
    for (let i = 0; i < sips.length; i++) {
      const before = pre(i);
      const refill = refilled(i);
      const left = refill ? series(samples, key, sips[i].to, refill.from - 1) : [];
      const after = refill ? (left.length ? Math.min(...left) : 0) : i + 1 < sips.length ? pre(i + 1) : series(samples, key, sips[i].to, samples.length - 1).at(-1);
      if (before === undefined || after === undefined) continue;
      if (before <= peak * 0.05) continue;
      if (before - after < LEVELS.eps) out.push(`${id} at ${samples[sips[i].from].t.toFixed(1)} s: a sip from ${key} does not lower its level (${before.toFixed(3)} → ${after.toFixed(3)} m)`);
    }
    const last = series(samples, key, sips[sips.length - 1].to, samples.length - 1).at(-1) ?? all[all.length - 1];
    if (last > peak * NEAR_EMPTY) out.push(`${id}: ${key} ends ${((100 * last) / peak).toFixed(0)}% full after the last sip (at most ${NEAR_EMPTY * 100}%)`);
  }
  return out;
}

// (d) The level never stands above the vessel's rim or below its floor.
export function boundProblems(id: string, samples: Sample[]): string[] {
  const out = new Set<string>();
  for (const s of samples)
    for (const v of s.vessels) {
      if (!v.held) continue;
      if (v.depth < -1e-4) out.add(`${id}: ${v.key}'s drink is below its floor`);
      const i = infoOf(v.kind);
      if (i.fill && i.floor + i.depth > i.top + 1e-4) out.add(`${id}: ${v.kind}'s drink stands over its rim`);
      if (over.has(v.kind)) out.add(`${id}: the drink in ${v.kind} stands over its rim`);
    }
  return [...out];
}
