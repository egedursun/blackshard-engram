import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { MAGNIFIER } from "../../../fx/props/library";
import { LIGHT_TABLE, LIGHT_TABLE_HEIGHT } from "../../../items/library";
import type { Frame, Held } from "../../frame";
import { bump, num, ramp, smooth, stepBetween, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { effect, hinge, reach, tool, workAt, type Offset } from "./common";
import * as Facet from "../../../items/facet";

export const LT = {
  search: 3.2,
  list: 3.2,
  view: 2.9,
  top: LIGHT_TABLE_HEIGHT + 0.008,
  forward: 0.22,
  photosRight: -0.4,
  searchRight: -0.3,
  filmRight: 0.2,
  lean: 0.9,
  searchLean: 1.35,
  viewLean: 1.4,
  viewForward: 0.28,
  viewUp: [0.05, 0.36, 0.26] as Vec3,
  viewTilt: -0.3,
  hover: 0.075,
  soft: 0.985,
  backNudge: [0.04, 0.05] as [number, number],
  lensReach: MAGNIFIER.handle + MAGNIFIER.lensR,
  grip: 0.03,
  film: { x0: -0.23, x1: 0.63, z: 0.25, w: 0.075, frames: 8 },
  photo: { x: -0.4, z: 0.02, w: 0.16 },
  photos: [
    [-0.6, -0.17],
    [-0.4, -0.17],
    [-0.2, -0.17],
    [-0.6, 0.02],
    [-0.4, 0.02],
    [-0.2, 0.02],
  ] as [number, number][],
  found: 1,
  searchEnter: 1.6,
  searchExit: 1.4,
  take: [0.42, 0.58] as [number, number],
  give: [0.42, 0.58] as [number, number],
  warm: "#ffd9a8",
  lit: "#22d3ee",
  pick: "#fbbf24",
};

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

const photosAt: Offset = { right: LT.searchRight, forward: LT.forward };
const filmAt: Offset = { right: LT.filmRight, forward: LT.forward };
const viewAt: Offset = { right: LT.photosRight, forward: LT.viewForward };

function spotOf(i: number): Vec3 {
  const P = LT.photos;
  const y = LT.top + LT.hover;
  return [P[i][0] + (P[i][1] < 0 ? LT.backNudge[0] : 0), y, P[i][1] + (P[i][1] < 0 ? LT.backNudge[1] : 0)];
}

export function lensPath(t: number): Vec3 {
  const P = LT.photos;
  const y = LT.top + LT.hover;
  const found: Vec3 = [P[LT.found][0], y - 0.02, P[LT.found][1] + LT.backNudge[1]];
  return vec(t, [
    [0, spotOf(3)],
    [0.5, spotOf(4)],
    [1.0, spotOf(5)],
    [1.55, spotOf(3)],
    [2.15, found],
    [2.75, found],
    [LT.search, spotOf(3)],
  ]);
}

export function lensFound(t: number): number {
  return bump(t, 2.1, 2.85, 0.45);
}

function lensFrame(s: Spot, f: Frame, lens: Vec3, held: number): Frame {
  f.hands.L = reach(m(s, lens[0], lens[1] + LT.grip, lens[2] + LT.lensReach), "L", { w: LT.soft, elbow: [0.8, -1, -0.2], wrist: [0.25, 0, 0] });
  f.held = held > 0.001 ? [{ kind: "magnifier", hand: "L", opacity: held }] : [];
  return f;
}

function lensHome(): Vec3 {
  return [LIGHT_TABLE.lens[0], LT.top + 0.011, LIGHT_TABLE.lens[1]];
}

function searchPose(s: Spot, f: Frame, t: number): Frame {
  const lens = lensPath(t);
  hinge(f, LT.searchLean - 0.25 * smooth(Math.max(0, lens[2] - 0.0) / 0.25));
  lensFrame(s, f, lens, 1);
  f.hands.R = reach(m(s, LT.searchRight + 0.3, LT.top + 0.05, 0.36), "R", { wrist: [0.4, 0, 0] });
  f.look = { p: m(s, lens[0], LT.top, lens[2]), w: 1 };
  return f;
}

export function magnifierHeld(phase: FxState["phase"], k: number, cut: boolean): number {
  if (phase === "enter") return ramp(k, LT.take[0], LT.take[1]);
  if (phase === "loop") return 1;
  if (phase === "exit") return cut ? 1 - smooth(Math.min(1, k / 0.7)) : 1 - ramp(k, LT.give[0], LT.give[1]);
  return 0;
}

const searchPhotos = tool({
  id: "search_photos",
  item: "light_table",
  loop: LT.search,
  enter: LT.searchEnter,
  exit: LT.searchExit,
  held: "magnifier",
  offset: photosAt,
  allow: [{ body: /^hand\.L$/, part: /^magnifier\./ }],
  pose: (_ctx, s, f, t) => searchPose(s, f, t),
  enterFrame(_ctx, s, t, k) {
    const work = searchPose(s, workAt(s, 0, photosAt), 0);
    const home = lensHome();
    const grab = workAt(s, t, photosAt);
    hinge(grab, LT.lean);
    lensFrame(s, grab, home, magnifierHeld("enter", k, false));
    grab.look = { p: m(s, home[0], home[1], home[2]), w: 1 };
    if (k < LT.take[0]) return stepBetween(workAt(s, t, { right: 0, forward: 0 }), grab, k / LT.take[0]);
    if (k < LT.take[1]) return grab;
    const f = stepBetween(grab, work, (k - LT.take[1]) / (1 - LT.take[1]));
    f.held = [{ kind: "magnifier", hand: "L", opacity: 1 }];
    return f;
  },
  exitFrame(_ctx, s, t, k, info) {
    const work = searchPose(s, workAt(s, 0, photosAt), 0);
    const end = workAt(s, t, { right: 0, forward: 0 });
    if (info.cut) {
      const f = stepBetween(work, end, k);
      f.held = [{ kind: "magnifier", hand: "L", opacity: magnifierHeld("exit", k, true) }];
      return f;
    }
    const home = lensHome();
    const down = workAt(s, t, photosAt);
    hinge(down, LT.lean);
    lensFrame(s, down, home, magnifierHeld("exit", k, false));
    down.look = { p: m(s, home[0], home[1], home[2]), w: 1 };
    if (k < LT.give[0]) {
      const f = stepBetween(work, down, k / LT.give[0]);
      f.held = [{ kind: "magnifier", hand: "L", opacity: 1 }];
      return f;
    }
    if (k < LT.give[1]) return down;
    const free = { ...down, held: [] as Held[] };
    return stepBetween(free, end, (k - LT.give[1]) / (1 - LT.give[1]));
  },
});

export function filmHalf(t: number): number {
  const F = LT.film;
  const full = (F.x1 - F.x0) / 2;
  const k = num(t, [
    [0, 1],
    [0.35, 1],
    [1.05, 0],
    [1.25, 0],
    [2.0, 1],
    [LT.list, 1],
  ]);
  return 0.06 + (full - 0.06) * k;
}

export function frameLight(t: number, i: number): number {
  const on = ramp(t, 1.9 + i * 0.11, 2.02 + i * 0.11);
  return on * (1 - ramp(t, 2.85, 3.15));
}

const listPhotos = tool({
  id: "list_photos",
  item: "light_table",
  loop: LT.list,
  offset: filmAt,
  pose(_ctx, s, f, t) {
    hinge(f, LT.lean);
    const F = LT.film;
    const half = filmHalf(t);
    const mid = (F.x0 + F.x1) / 2;
    const lift = 0.04 * bump(t, 0.3, 1.3) + 0.03 * bump(t, 1.2, 2.1);
    f.hands.L = reach(m(s, mid - half + 0.03, LT.top + 0.05 + lift, F.z + 0.04), "L", { w: LT.soft, wrist: [0.35, 0, -0.2] });
    f.hands.R = reach(m(s, mid + half - 0.03, LT.top + 0.05 + lift, F.z + 0.04), "R", { w: LT.soft, wrist: [0.35, 0, 0.2] });
    const step = (F.x1 - F.x0) / F.frames;
    const lit = Math.max(0, Math.min(F.frames - 1, (t - 1.9) / 0.11));
    const gx = t < 1.9 ? mid : F.x0 + (lit + 0.5) * step;
    const back = ramp(t, 2.9, LT.list);
    f.look = { p: m(s, gx + (mid - gx) * back, LT.top, F.z), w: 1 };
    return f;
  },
});

export function viewLift(t: number): number {
  return num(t, [
    [0, 0],
    [0.45, 0],
    [1.05, 1],
    [2.05, 1],
    [2.6, 0],
    [LT.view, 0],
  ]);
}

export function photoHeld(t: number): number {
  return ramp(t, 0.3, 0.45) * (1 - ramp(t, 2.6, 2.75));
}

export function photoPose(t: number): { c: Vec3; tilt: number } {
  const k = viewLift(t);
  const P = LT.photo;
  const c: Vec3 = [P.x + LT.viewUp[0] * k, LT.top + 0.004 + LT.viewUp[1] * k, P.z + LT.viewUp[2] * k];
  return { c, tilt: LT.viewTilt * k + 0.06 * Math.sin(t * 2.2) * k };
}

const viewPhotos = tool({
  id: "view_photos",
  item: "light_table",
  loop: LT.view,
  offset: viewAt,
  held: "photo",
  allow: [{ body: /^hand\./, part: /^table\.(photo|image|sun|lightbox|frame|bezel)$/ }],
  approach: { lift: 0.12, back: 0.06, split: 0.5 },
  pose(_ctx, s, f, t) {
    const k = viewLift(t);
    hinge(f, LT.viewLean * (1 - 0.8 * k));
    const p = photoPose(t);
    const half = LT.photo.w / 2 + 0.012;
    const grip = (dx: number): Vec3 => m(s, p.c[0] + dx, p.c[1] + 0.035, p.c[2] + 0.03 * Math.cos(p.tilt));
    f.hands.L = reach(grip(-half), "L", { w: LT.soft, wrist: [0.3, 0, -0.5] });
    f.hands.R = reach(grip(half), "R", { w: LT.soft, wrist: [0.3, 0, 0.5] });
    const o = photoHeld(t);
    if (o > 0.001) f.held = [{ kind: "photo", hand: null, at: m(s, p.c[0], p.c[1], p.c[2]), rot: [p.tilt, 0, 0], opacity: o }];
    f.look = { p: m(s, p.c[0], p.c[1] - 0.02, p.c[2] - 0.04 * k), w: 1 };
    return f;
  },
});

function lightTableFx(live: Live) {
  const mag = live.part("table.magnifier");
  const film = live.part("table.film");
  const frames = live.part("glow.frames");
  const P = LT.photo;
  const photo = live.model.children.filter((o) => (o.name === "table.photo" || o.name === "table.image" || o.name === "table.sun") && Math.abs(o.position.x - P.x) < 0.06 && Math.abs(o.position.z - P.z) < 0.05);
  const F = LT.film;
  const ink = new THREE.MeshStandardMaterial({ color: "#2a2f38", roughness: 0.4 });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1, 0.002, F.w), ink);
  strip.name = "fx.film";
  live.overlay.add(strip);
  const rolls = [0, 1].map(() => {
    const o = new THREE.Mesh(Facet.cylinder(0.02, 0.02, F.w + 0.01, 16), ink.clone());
    o.rotation.x = Math.PI / 2;
    o.name = "fx.film.roll";
    live.overlay.add(o);
    return o;
  });
  const step = (F.x1 - F.x0) / F.frames;
  const warm = new THREE.Color(LT.warm);
  const cyan = new THREE.Color(LT.lit);
  const cells = Array.from({ length: F.frames }, (_, i) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.002, 0.05), fxMat(LT.warm, 1.2));
    o.position.set(F.x0 + (i + 0.5) * step, LT.top + 0.0035, F.z);
    o.name = "fx.film.frame";
    live.overlay.add(o);
    return o;
  });
  const pick = new THREE.Mesh(Facet.ring(0.09, 0.108, 4, 1), fxMat(LT.pick, 2.6));
  pick.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
  pick.scale.set(1.0, 0.78, 1);
  pick.name = "fx.photo.pick";
  live.overlay.add(pick);
  const shine = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.13), fxMat("#fff6e0", 1.6, 0.55));
  shine.rotation.x = -Math.PI / 2;
  shine.name = "fx.photo.light";
  live.overlay.add(shine);
  return (st: FxState) => {
    strip.visible = pick.visible = shine.visible = false;
    for (const r of rolls) r.visible = false;
    for (const c of cells) c.visible = false;
    if (mag) fade(mag, 1);
    if (film) film.visible = true;
    if (frames) frames.visible = true;
    for (const o of photo) fade(o, 1);
    if (!st.move || st.phase === "idle") return;
    const on = effect(st);
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "search_photos") {
      if (mag) fade(mag, 1 - magnifierHeld(st.phase, st.k, st.cut));
      const found = st.phase === "loop" ? lensFound(t) : 0;
      if (found > 0) {
        const p = LT.photos[LT.found];
        pick.position.set(p[0], LT.top + 0.006, p[1]);
        pick.scale.set(1 + 0.08 * found, 0.78 + 0.06 * found, 1);
        fade(pick, found);
      }
      return;
    }
    if (st.move === "list_photos") {
      if (st.phase !== "loop") return;
      if (film) film.visible = false;
      if (frames) frames.visible = false;
      const mid = (F.x0 + F.x1) / 2;
      const half = filmHalf(t);
      const full = (F.x1 - F.x0) / 2;
      const rolled = 1 - (half - 0.06) / (full - 0.06);
      strip.visible = true;
      strip.scale.x = half * 2;
      strip.position.set(mid, LT.top + 0.001, F.z);
      rolls.forEach((r, i) => {
        r.position.set(mid + (i ? half : -half), LT.top + 0.004 + 0.018 * rolled, F.z);
        r.scale.setScalar(0.2 + 0.8 * rolled);
        fade(r, Math.min(1, rolled * 4));
      });
      cells.forEach((c, i) => {
        const cx = F.x0 + (i + 0.5) * step;
        const inside = Math.abs(cx - mid) + 0.0425 <= half + 0.002;
        c.visible = inside;
        if (!inside) return;
        const k = frameLight(t, i);
        const mat = c.material as THREE.MeshStandardMaterial;
        mat.color.copy(warm).lerp(cyan, k);
        mat.emissive.copy(warm).lerp(cyan, k);
        mat.emissiveIntensity = 1.2 + 1.8 * k;
        c.scale.set(1 + 0.12 * k, 1, 1 + 0.12 * k);
      });
      return;
    }
    if (st.move === "view_photos") {
      const lt = st.phase === "loop" ? st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : 0;
      const held = st.phase === "loop" ? photoHeld(lt) : st.phase === "exit" && st.cut ? photoHeld(lt) * (1 - smooth(Math.min(1, st.k / 0.7))) : 0;
      for (const o of photo) fade(o, 1 - held);
      const k = st.phase === "loop" ? viewLift(lt) : 0;
      if (k > 0.01) {
        shine.position.set(P.x + LT.viewUp[0] * k, LT.top + 0.003, P.z + LT.viewUp[2] * k * 0.5);
        fade(shine, on * k * 0.9);
      }
    }
  };
}

export const LIGHT_TABLE_KIT: Kit = { kind: "light_table", face: 2, moves: [searchPhotos, listPhotos, viewPhotos], fx: lightTableFx };
