import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { MAGNIFIER } from "../../../fx/props/library";
import { LIGHT_TABLE, LIGHT_TABLE_HEIGHT } from "../../../items/library";
import type { Frame, Held } from "../../frame";
import { leanBody } from "../../stance";
import { bump, num, ramp, stepBetween, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { crouch, effect, reach, tool, workAt, type Offset } from "./common";

export const LT = {
  search: 3.2,
  list: 3.2,
  view: 2.9,
  top: LIGHT_TABLE_HEIGHT + 0.008,
  forward: 0.3,
  photosRight: -0.42,
  filmRight: 0.2,
  lean: 0.75,
  viewLean: 1.1,
  viewCrouch: 0.12,
  viewShift: [0.14, 0.24, 0.1] as Vec3,
  viewTilt: 0.5,
  viewForward: 0.33,
  hover: 0.075,
  searchLean: 1.0,
  searchCrouch: 0.07,
  searchForward: 0.34,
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
  found: 4,
  searchEnter: 1.6,
  searchExit: 1.4,
};

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

const photosAt: Offset = { right: LT.photosRight, forward: LT.searchForward };
const filmAt: Offset = { right: LT.filmRight, forward: LT.forward };

function lensPath(t: number): Vec3 {
  const P = LT.photos;
  const y = LT.top + LT.hover;
  const at = (i: number): Vec3 => [P[i][0] + (P[i][1] < 0 ? LT.backNudge[0] : 0), y, P[i][1] + (P[i][1] < 0 ? LT.backNudge[1] : 0)];
  return vec(t, [
    [0, at(3)],
    [0.5, at(0)],
    [1.0, at(1)],
    [1.5, at(5)],
    [1.9, at(4)],
    [2.25, [P[LT.found][0], y - 0.03, P[LT.found][1]]],
    [2.8, [P[LT.found][0], y - 0.03, P[LT.found][1]]],
    [LT.search, at(3)],
  ]);
}

function lensFrame(s: Spot, f: Frame, lens: Vec3): Frame {
  f.hands.L = reach(m(s, lens[0], lens[1] + LT.grip, lens[2] + LT.lensReach), "L", { elbow: [0.8, -1, -0.2], wrist: [0.25, 0, 0] });
  f.held = [{ kind: "magnifier", hand: "L", opacity: 1 }];
  return f;
}

function lensHome(): Vec3 {
  return [LIGHT_TABLE.lens[0], LT.top + 0.011, LIGHT_TABLE.lens[1]];
}

function searchPose(s: Spot, f: Frame, t: number): Frame {
  f.body = leanBody(f.body, LT.searchLean);
  crouch(f, LT.searchCrouch);
  const lens = lensPath(t);
  lensFrame(s, f, lens);
  f.hands.R = reach(m(s, LT.photosRight + 0.22, LT.top + 0.06, 0.38), "R", { wrist: [0.4, 0, 0] });
  f.look = { p: m(s, lens[0], LT.top, lens[2]), w: 1 };
  return f;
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
    const grab = (w: number) => {
      const f = leanBody(workAt(s, t, photosAt).body, LT.lean * w);
      const at = workAt(s, t, photosAt);
      at.body = f;
      const home = lensHome();
      lensFrame(s, at, [home[0], home[1] + 0.03 * (1 - w), home[2]]);
      at.held = [];
      at.look = { p: m(s, home[0], home[1], home[2]), w: 1 };
      return at;
    };
    if (k < 0.45) return stepBetween(workAt(s, t, { right: 0, forward: 0 }), grab(1), k / 0.45);
    const held = grab(1);
    held.held = [{ kind: "magnifier", hand: "L", opacity: 1 }];
    return stepBetween(held, work, (k - 0.45) / 0.55);
  },
  exitFrame(_ctx, s, t, k, info) {
    const work = searchPose(s, workAt(s, 0, photosAt), 0);
    const home = lensHome();
    const down = workAt(s, t, photosAt);
    down.body = leanBody(down.body, LT.lean);
    lensFrame(s, down, home);
    down.look = { p: m(s, home[0], home[1], home[2]), w: 1 };
    if (info.cut) {
      const end = workAt(s, t, { right: 0, forward: 0 });
      return stepBetween(work, end, k);
    }
    if (k < 0.5) return stepBetween(work, down, k / 0.5);
    const free = { ...down, held: [] as Held[] };
    return stepBetween(free, workAt(s, t, { right: 0, forward: 0 }), (k - 0.5) / 0.5);
  },
});

function filmReach(t: number): number {
  return num(t, [
    [0, 0],
    [0.3, 0],
    [1.5, 1],
    [2.6, 1],
    [LT.list, 0],
  ]);
}

const listPhotos = tool({
  id: "list_photos",
  item: "light_table",
  loop: LT.list,
  offset: filmAt,
  pose(_ctx, s, f, t) {
    f.body = leanBody(f.body, LT.lean * 0.8);
    const F = LT.film;
    const k = filmReach(t);
    const lift = 0.05 * bump(t, 2.55, LT.list);
    const mid = (F.x0 + F.x1) / 2;
    const half = 0.05 + ((F.x1 - F.x0) / 2 - 0.05) * k;
    f.hands.L = reach(m(s, mid - half + 0.04, LT.top + 0.055 + lift, F.z + 0.03), "L", { wrist: [0.35, 0, -0.2] });
    f.hands.R = reach(m(s, mid + half - 0.04, LT.top + 0.055 + lift, F.z + 0.03), "R", { wrist: [0.35, 0, 0.2] });
    const lit = Math.min(F.frames - 1, Math.floor(ramp(t, 1.4, 2.8) * F.frames));
    f.look = { p: m(s, F.x0 + ((lit + 0.5) / F.frames) * (F.x1 - F.x0), LT.top, F.z), w: 1 };
    return f;
  },
});

function viewLift(t: number): number {
  return num(t, [
    [0, 0],
    [0.35, 0],
    [0.95, 1],
    [2.15, 1],
    [2.65, 0],
    [LT.view, 0],
  ]);
}

function photoPose(t: number): { c: Vec3; tilt: number; held: boolean } {
  const k = viewLift(t);
  const P = LT.photo;
  const c: Vec3 = [P.x + LT.viewShift[0] * k, LT.top + 0.004 + LT.viewShift[1] * k, P.z + LT.viewShift[2] * k];
  return { c, tilt: LT.viewTilt * k + 0.08 * Math.sin(t * 2.2) * k, held: t > 0.3 && t < 2.7 };
}

const viewPhotos = tool({
  id: "view_photos",
  item: "light_table",
  loop: LT.view,
  offset: { right: LT.photosRight, forward: LT.viewForward },
  held: "photo",
  allow: [{ body: /^hand\./, part: /^table\.(photo|image|sun|lightbox|frame|bezel)$/ }],
  approach: { lift: 0.14, back: 0.08, split: 0.5 },
  pose(_ctx, s, f, t) {
    const k = viewLift(t);
    f.body = leanBody(f.body, LT.viewLean * (1 - 0.65 * k));
    crouch(f, LT.viewCrouch * (1 - k));
    const p = photoPose(t);
    const half = LT.photo.w / 2 + 0.012;
    const grip = (dx: number): Vec3 => m(s, p.c[0] + dx, p.c[1] + 0.04, p.c[2] + 0.02 * Math.cos(p.tilt));
    f.hands.L = reach(grip(-half), "L", { wrist: [0.3, 0, -0.5] });
    f.hands.R = reach(grip(half), "R", { wrist: [0.3, 0, 0.5] });
    if (p.held) f.held = [{ kind: "photo", hand: null, at: m(s, p.c[0], p.c[1], p.c[2]), rot: [p.tilt, 0, 0], opacity: 1 }];
    f.look = { p: m(s, p.c[0], p.c[1], p.c[2]), w: 1 };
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
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1, 0.002, F.w), new THREE.MeshStandardMaterial({ color: "#2a2f38", roughness: 0.4 }));
  strip.name = "fx.film";
  live.overlay.add(strip);
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, F.w + 0.01, 16), new THREE.MeshStandardMaterial({ color: "#2a2f38", roughness: 0.4 }));
  roll.rotation.x = Math.PI / 2;
  roll.name = "fx.film.roll";
  live.overlay.add(roll);
  const roll2 = roll.clone();
  roll2.material = (roll.material as THREE.MeshStandardMaterial).clone();
  live.overlay.add(roll2);
  const step = (F.x1 - F.x0) / F.frames;
  const cells = Array.from({ length: F.frames }, (_, i) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(step * 0.8, 0.002, F.w * 0.66), fxMat("#ffd9a8", 1.6));
    o.position.set(F.x0 + (i + 0.5) * step, LT.top + 0.0035, F.z);
    o.name = "fx.film.frame";
    live.overlay.add(o);
    return o;
  });
  const pick = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.105, 4, 1), fxMat("#59d6e8", 2.4));
  pick.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
  pick.scale.set(1.0, 0.78, 1);
  pick.name = "fx.photo.pick";
  live.overlay.add(pick);
  return (st: FxState) => {
    strip.visible = roll.visible = roll2.visible = pick.visible = false;
    for (const c of cells) c.visible = false;
    if (mag) mag.visible = true;
    if (film) film.visible = true;
    if (frames) frames.visible = true;
    for (const o of photo) o.visible = true;
    const on = effect(st);
    if (!st.move || st.phase === "idle") return;
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "search_photos") {
      const holding = st.phase === "loop" || (st.phase === "enter" && st.k >= 0.45) || (st.phase === "exit" && !st.cut && st.k < 0.5);
      if (mag) mag.visible = !holding;
      if (st.phase === "exit" && st.cut && mag) mag.visible = st.k > 0.35;
      const found = st.phase === "loop" ? bump(t, 2.2, 3.0, 0.4) : 0;
      if (found > 0) {
        pick.visible = true;
        const p = LT.photos[LT.found];
        pick.position.set(p[0], LT.top + 0.006, p[1]);
        fade(pick, found);
      }
      return;
    }
    if (st.move === "list_photos") {
      if (film) film.visible = false;
      if (frames) frames.visible = false;
      const k = st.phase === "loop" ? filmReach(t) : st.phase === "enter" ? 0 : 1 - st.k;
      const mid = (F.x0 + F.x1) / 2;
      const half = 0.05 + ((F.x1 - F.x0) / 2 - 0.05) * k;
      strip.visible = roll.visible = roll2.visible = true;
      strip.scale.x = half * 2;
      strip.position.set(mid, LT.top + 0.002, F.z);
      roll.position.set(mid - half, LT.top + 0.022, F.z);
      roll2.position.set(mid + half, LT.top + 0.022, F.z);
      fade(strip, 1);
      fade(roll, 1);
      fade(roll2, 1);
      const len = half * 2;
      void len;
      const lit = st.phase === "loop" ? ramp(t, 1.4, 2.8) * F.frames : 0;
      cells.forEach((c, i) => {
        const cx = F.x0 + (i + 0.5) * step;
        c.visible = Math.abs(cx - mid) + step * 0.4 <= half + 0.01;
        fade(c, on * Math.min(1, Math.max(0.15, lit - i)));
      });
      return;
    }
    if (st.move === "view_photos") {
      const held = st.phase === "loop" && photoPose(t).held;
      for (const o of photo) o.visible = !held;
    }
  };
}

export const LIGHT_TABLE_KIT: Kit = { kind: "light_table", moves: [searchPhotos, listPhotos, viewPhotos], fx: lightTableFx };
