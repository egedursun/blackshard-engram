import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { HELIX } from "../../../items/command/lab";
import type { Placement } from "../../../items/spec";
import { ISO } from "../../../scene/camera";
import { spot } from "../../spots";
import { clonePose, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { at, bump, num, ramp, smooth, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { camSide, effect, modelPoint, palmLocal, reach, tool } from "./common";

export const DNA = {
  overview: 3.6,
  traits: 3.2,
  risks: 3.6,
  clinvar: 3.4,
  drug: 3.0,
  lookup: 3.2,
  enter: 0.6,
  exit: 0.8,
  touch: HELIX.tubeR + 0.055,
  off: 0.05,
  lean: 0.3,
  grip: 0.4,
  turn: 0.36,
  gripY: 1.22,
  traitRungs: [15, 17, 19],
  traitAngle: 0.3,
  riskRungs: [22, 16, 11],
  clinvarRungs: [16, 19],
  clipAngles: [0.2, 0.42],
  drugRungs: [15, 18],
  drugAngle: 0.28,
  lookupRungs: [7, 16, 23],
  screen: { y: 0.74, back: 0.045, cy: 0.06, cz: 0.0135, tilt: 0.4 },
  rise: { y: 0.27, z: 0.12 },
  yellow: "#fbbf24",
  red: "#ff5f7e",
  cyan: "#22d3ee",
  violet: "#8b6cff",
  lavender: "#c4b5fd",
  rungGlow: 2.6,
  iconAngle: 1.25,
  iconR: 0.5,
  iconScale: 2.4,
  face: 1,
  lookFace: 1.6,
};

export function rungY(k: number): number {
  return HELIX.from + (k / (HELIX.steps - 1)) * (HELIX.to - HELIX.from);
}

export function rungAngle(k: number): number {
  return (k / (HELIX.steps - 1)) * HELIX.turns * Math.PI * 2;
}

const TOUCH = [{ body: /^hand\./, part: /^(helix\.glass|screen\.dna|helix\.bezel)$/ }];

function pick(list: number[], cycle: number): number {
  return list[((cycle % list.length) + list.length) % list.length];
}

function span(s: Spot): number {
  const c = s.model(0, 0, 0);
  return Math.hypot(s.pose.x - c[0], s.pose.y - c[2]);
}

function aim(s: Spot): number {
  const c = s.model(0, 0, 0);
  return Math.atan2(c[0] - s.pose.x, c[2] - s.pose.y);
}

function sign(s: Spot): number {
  return camSide(aim(s)) === "R" ? 1 : -1;
}

export function around(s: Spot, angle: number, y: number, r = DNA.touch): Vec3 {
  const d = span(s);
  return at({ x: s.pose.x, y: s.pose.y, heading: aim(s) }, r * Math.sin(angle), y, d - r * Math.cos(angle));
}

function aroundLocal(place: Placement, s: Spot, angle: number, y: number, r = DNA.touch): THREE.Vector3 {
  const w = around(s, angle, y, r);
  return modelPoint(place, new THREE.Vector3(w[0], w[1], w[2]));
}

function hinge(f: Frame, amount: number): Frame {
  const p = clonePose(f.body);
  nudge(p, "hips", 0.2 * amount);
  nudge(p, "spine", 0.2 * amount);
  nudge(p, "chest", 0.12 * amount);
  nudge(p, "head", -0.2 * amount);
  p.hips = [p.hips[0], p.hips[1] + 0.005 * amount, p.hips[2] - 0.09 * amount];
  f.body = p;
  return f;
}

function reachFor(y: number, side = 0): number {
  return DNA.lean + Math.max(0, 1.3 - y) * 0.9 + side * 0.15;
}

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function touchAt(s: Spot, f: Frame, side: "L" | "R", p: Vec3, k: number, extra: Partial<Parameters<typeof reach>[2]> = {}): Frame {
  if (k <= 0.001) return f;
  const rest: Vec3 = at(f, (side === "R" ? 1 : -1) * 0.2, 0.95, 0.18);
  f.hands[side] = reach(lerp(rest, p, k), side, { w: Math.min(1, k * 3), ...extra });
  void s;
  return f;
}

function nearSide(s: Spot, f: Frame): "L" | "R" {
  const c = padPoint(s.place, 0, 0, 0);
  const p = s.model(c[0], c[1], c[2]);
  const l = at(f, -0.2, 1.4, 0);
  const r = at(f, 0.2, 1.4, 0);
  return Math.hypot(p[0] - l[0], p[2] - l[2]) < Math.hypot(p[0] - r[0], p[2] - r[2]) ? "L" : "R";
}

function overviewSpin(t: number): number {
  const push = ramp(t, 0.75, 1.65) * DNA.turn;
  const coast = ramp(t, 1.65, 3.0);
  return push + (Math.PI * 2 - DNA.turn) * coast * (1 - 0.15 * (1 - coast));
}

function overviewHands(t: number): { k: number; turn: number; out: number } {
  const L = DNA.overview;
  const k = num(t, [
    [0, 0],
    [0.15, 0],
    [0.6, 1],
    [1.95, 1],
    [2.5, 0],
    [L, 0],
  ]);
  const turn = num(t, [
    [0, 0],
    [0.75, 0],
    [1.65, 1],
    [L, 1],
  ]);
  const out = num(t, [
    [0, DNA.off],
    [0.45, DNA.off],
    [0.7, 0],
    [1.65, 0],
    [1.9, DNA.off],
    [L, DNA.off],
  ]);
  return { k, turn: t > 2.5 ? 0 : turn, out };
}

const overview = tool({
  id: "dna_overview",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.overview,
  enter: DNA.enter,
  exit: DNA.exit,
  pose(_ctx, s, f, t) {
    const sg = sign(s);
    const h = overviewHands(t);
    hinge(f, DNA.lean + 0.25 * h.k);
    const cam = camSide(f.heading);
    const other = cam === "R" ? "L" : "R";
    const shift = sg * DNA.turn * h.turn;
    touchAt(s, f, cam, around(s, sg * DNA.grip + shift, DNA.gripY, DNA.touch + h.out), h.k, { wrist: [0, 0, sg * 0.5] });
    touchAt(s, f, other, around(s, -sg * DNA.grip + shift, DNA.gripY, DNA.touch + h.out), h.k, { wrist: [0, 0, -sg * 0.5] });
    const c = s.model(0, 0, 0);
    f.look = { p: [c[0], num(t, [[0, 1.25], [1.4, 1.2], [2.8, 1.75], [3.3, 1.3], [DNA.overview, 1.25]]), c[2]], w: 1 };
    return f;
  },
});

function touchK(t: number, from: number, to: number, period: number): number {
  return num(t, [
    [0, 0],
    [from, 0],
    [from + 0.45, 1],
    [to, 1],
    [to + 0.55, 0],
    [period, 0],
  ]);
}

const traits = tool({
  id: "dna_traits",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.traits,
  enter: DNA.enter,
  exit: DNA.exit,
  pose(_ctx, s, f, t, cycle) {
    const rung = pick(DNA.traitRungs, cycle);
    const y = rungY(rung);
    const k = touchK(t, 0.25, 1.7, DNA.traits);
    hinge(f, DNA.lean + (reachFor(y, 1) - DNA.lean) * k);
    touchAt(s, f, camSide(f.heading), around(s, sign(s) * DNA.traitAngle, y), k);
    const icon = around(s, sign(s) * DNA.iconAngle, y + 0.1, DNA.iconR);
    const touch = around(s, sign(s) * DNA.traitAngle, y, HELIX.tubeR);
    f.look = { p: lerp(touch, icon, ramp(t, 1.0, 1.6) * (1 - ramp(t, 2.5, 3.0))), w: 1 };
    return f;
  },
});

function riskLook(t: number): number {
  const ys = DNA.riskRungs.map(rungY);
  const L = DNA.risks;
  return num(t, [
    [0, ys[0]],
    [0.8, ys[0]],
    [1.25, ys[1]],
    [1.95, ys[1]],
    [2.4, ys[2]],
    [3.05, ys[2]],
    [L, ys[0]],
  ]);
}

function riskFocus(t: number): number {
  return t < 1.05 ? 0 : t < 2.2 ? 1 : t < 3.2 ? 2 : 0;
}

const risks = tool({
  id: "dna_health_risks",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.risks,
  enter: DNA.enter,
  exit: DNA.exit,
  pose(_ctx, s, f, t) {
    const y = riskLook(t);
    const bendK = Math.max(0, Math.min(1, (1.5 - y) / 0.6));
    hinge(f, DNA.lean + 0.65 * bendK);
    for (const side of ["L", "R"] as const) {
      const sx = side === "R" ? 1 : -1;
      f.hands[side] = reach(at(f, sx * 0.14, 0.9 - 0.04 * bendK, 0.12 + 0.2 * bendK), side, { w: 0.35 + 0.65 * bendK, wrist: [0.5, 0, -sx * 0.2] });
    }
    f.look = { p: around(s, sign(s) * 0.15, y, 0), w: 1 };
    return f;
  },
});

function clipBeat(t: number): { i: number; local: number } {
  const n = DNA.clinvarRungs.length;
  const w = (DNA.clinvar - 0.4) / n;
  const i = Math.min(n - 1, Math.floor(t / w));
  return { i, local: Math.min(1, (t - i * w) / w) };
}

function clipK(local: number): number {
  return num(local, [
    [0, 0],
    [0.2, 0],
    [0.5, 1],
    [0.66, 1],
    [1, 0],
  ]);
}

const clinvar = tool({
  id: "dna_clinvar",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.clinvar,
  enter: DNA.enter,
  exit: DNA.exit,
  pose(_ctx, s, f, t) {
    const { i, local } = clipBeat(t);
    const k = t > DNA.clinvar - 0.4 ? 0 : clipK(local);
    const y = rungY(DNA.clinvarRungs[i]);
    const press = 0.015 * bump(local, 0.55, 0.7);
    hinge(f, DNA.lean + (reachFor(y, 1) - DNA.lean) * k);
    touchAt(s, f, camSide(f.heading), around(s, sign(s) * DNA.clipAngles[i], y + 0.04, DNA.touch + 0.02 - press), k);
    f.look = { p: around(s, sign(s) * DNA.clipAngles[i], y, HELIX.tubeR), w: 1 };
    return f;
  },
});

function drugBeat(t: number): { k: number; squeeze: number; drop: number } {
  const k = num(t, [
    [0, 0],
    [0.2, 0],
    [0.7, 1],
    [1.7, 1],
    [2.3, 0],
    [DNA.drug, 0],
  ]);
  return { k, squeeze: bump(t, 0.8, 1.15), drop: ramp(t, 1.0, 1.45) };
}

const drug = tool({
  id: "dna_drug_response",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.drug,
  enter: DNA.enter,
  exit: DNA.exit,
  pose(_ctx, s, f, t, cycle) {
    const rung = pick(DNA.drugRungs, cycle);
    const y = rungY(rung) + 0.2;
    const { k } = drugBeat(t);
    hinge(f, DNA.lean + (reachFor(y - 0.1, 1) - DNA.lean) * k);
    touchAt(s, f, camSide(f.heading), around(s, sign(s) * DNA.drugAngle, y, DNA.touch + 0.05), k, { wrist: [0.3, 0, 0] });
    f.look = { p: around(s, sign(s) * DNA.drugAngle, rungY(rung) + 0.05, HELIX.tubeR), w: 1 };
    return f;
  },
});

function consoleZ(place: Pick<Placement, "w" | "d">): number {
  return Math.min(place.w, place.d) / 2 - 0.01 - DNA.screen.back;
}

export function padPoint(place: Pick<Placement, "w" | "d">, dx: number, dy: number, lift: number, raise = 1): Vec3 {
  const p = screenPoint(place, dx, dy, lift);
  return [p[0], p[1] + DNA.rise.y * raise, p[2] + DNA.rise.z * raise];
}

export function screenPoint(place: Pick<Placement, "w" | "d">, dx: number, dy: number, lift: number): Vec3 {
  const S = DNA.screen;
  const c = Math.cos(-S.tilt);
  const sn = Math.sin(-S.tilt);
  const y = S.cy + dy;
  const z = S.cz + lift;
  return [dx, S.y + y * c - z * sn, consoleZ(place) + y * sn + z * c];
}

const KEYS: [number, number][] = [
  [-0.05, 0.02],
  [0.05, -0.015],
  [0.0, 0.02],
  [0.05, 0.02],
];

function lookupTap(place: Placement, t: number): { p: Vec3; k: number; key: number } {
  const hover = padPoint(place, 0, 0.0, 0.07);
  const list: [number, Vec3][] = [[0.55, hover]];
  KEYS.forEach(([x, y], i) => {
    const a = 0.65 + i * 0.22;
    list.push([a, padPoint(place, x, y, 0.05)]);
    list.push([a + 0.07, padPoint(place, x, y, 0.015)]);
    list.push([a + 0.14, padPoint(place, x, y, 0.05)]);
  });
  list.push([1.65, hover]);
  const p = vec(t, [[0, hover], ...list, [DNA.lookup, hover]]);
  const k = num(t, [
    [0, 0],
    [0.1, 0],
    [0.55, 1],
    [1.65, 1],
    [2.1, 0],
    [DNA.lookup, 0],
  ]);
  const key = KEYS.findIndex((_, i) => t >= 0.65 + i * 0.22 + 0.05 && t < 0.65 + i * 0.22 + 0.13);
  return { p, k, key };
}

export function lookupSpin(t: number): number {
  const k = ramp(t, 1.6, 2.7);
  return Math.PI * 4 * (1 - Math.pow(1 - k, 2));
}

const lookup = tool({
  id: "dna_lookup",
  item: "dna_helix",
  allow: TOUCH,
  loop: DNA.lookup,
  enter: DNA.enter,
  exit: DNA.exit,
  offset: { right: 0, forward: 0.06 },
  pose(_ctx, s, f, t, cycle) {
    const c = lookupTap(s.place, t);
    hinge(f, DNA.lean + 0.15 * c.k);
    const side = nearSide(s, f);
    const local = c.p;
    touchAt(s, f, side, s.model(local[0], local[1], local[2]), c.k, { wrist: [0.6, 0, 0] });
    const screen = padPoint(s.place, 0, 0, 0);
    const rung = pick(DNA.lookupRungs, cycle);
    const sp = s.model(screen[0], screen[1], screen[2]);
    const hp = s.model(0, rungY(rung), 0);
    const up = ramp(t, 1.55, 2.0);
    f.look = { p: lerp(sp, hp, up), w: 1 };
    return f;
  },
});

const rungGeo = new Map<number, THREE.BufferGeometry>();

function rungGeometry(k: number): THREE.BufferGeometry {
  let g = rungGeo.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(0.022, 0.022, HELIX.radius * 2 - 0.03, 10);
    g.rotateZ(Math.PI / 2);
    g.rotateY(rungAngle(k) - Math.PI / 2);
    g.translate(0, rungY(k), 0);
    rungGeo.set(k, g);
  }
  return g;
}

function icon(kind: "eye" | "ruler"): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.trait";
  const mat = fxMat(DNA.yellow, 2.4);
  const dark = fxMat("#07070b", 0);
  const plate = new THREE.Mesh(new THREE.CircleGeometry(0.075, 28), fxMat("#07070b", 0.2, 0.82));
  plate.position.z = -0.004;
  g.add(plate);
  if (kind === "eye") {
    const lid = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.007, 8, 28), mat);
    lid.scale.set(1, 0.55, 1);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.019, 18), mat);
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.008, 14), dark);
    pupil.position.z = 0.001;
    g.add(lid, iris, pupil);
  } else {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.026, 0.004), mat));
    for (let i = 0; i < 6; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.004, i % 2 ? 0.01 : 0.016, 0.006), dark);
      tick.position.set(-0.05 + i * 0.02, 0.006, 0.002);
      g.add(tick);
    }
  }
  for (const c of g.children) c.name = "fx.trait";
  return g;
}

function clipMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.clip";
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.056, 0.022), fxMat(DNA.lavender, 1.1));
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.014, 0.03), new THREE.MeshStandardMaterial({ color: "#d6dce4", metalness: 0.7, roughness: 0.3 }));
  jaw.position.y = -0.034;
  const dot = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.004), fxMat(DNA.red, 2.6));
  dot.position.set(0, 0.008, 0.012);
  for (const o of [body, jaw, dot]) {
    o.name = "fx.clip";
    o.castShadow = false;
    g.add(o);
  }
  return g;
}

function dnaFx(live: Live) {
  const s = spot(live.id);
  const sg = sign(s);
  const spinning = [...live.parts("helix.strand"), ...live.parts("helix.rung")];
  const helix = new THREE.Group();
  helix.name = "fx.helix";
  live.overlay.add(helix);
  const glows = Array.from({ length: HELIX.steps }, (_, k) => {
    const o = new THREE.Mesh(rungGeometry(k), fxMat(DNA.cyan, DNA.rungGlow));
    o.name = "fx.rung";
    helix.add(o);
    return o;
  });
  const bands = Array.from({ length: 3 }, () => {
    const o = new THREE.Mesh(new THREE.TorusGeometry(HELIX.tubeR + 0.008, 0.012, 8, 48), fxMat(DNA.yellow, 3));
    o.rotation.x = Math.PI / 2;
    o.name = "fx.band";
    live.overlay.add(o);
    return o;
  });
  const band = (i: number, k: number, color: string, level: number) => {
    const o = bands[i];
    if (level <= 0.01) return;
    o.visible = true;
    o.position.y = rungY(k);
    const mat = o.material as THREE.MeshStandardMaterial;
    mat.color.set(color);
    mat.emissive.set(color);
    fade(o, level);
  };
  const eye = icon("eye");
  const ruler = icon("ruler");
  live.overlay.add(eye, ruler);
  const clips = DNA.clinvarRungs.map(() => {
    const g = clipMesh();
    live.overlay.add(g);
    return g;
  });
  const pipette = new THREE.Group();
  pipette.name = "fx.pipette";
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), new THREE.MeshStandardMaterial({ color: "#f472b6", roughness: 0.5 }));
  bulb.position.y = 0.13;
  bulb.scale.set(1, 1.3, 1);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.004, 0.16, 12), new THREE.MeshStandardMaterial({ color: "#e8f8fc", roughness: 0.1, transparent: true, opacity: 0.55 }));
  tube.position.y = 0.03;
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.003, 0.09, 10), fxMat(DNA.violet, 1.8));
  fluid.position.y = -0.0;
  for (const o of [bulb, tube, fluid]) {
    o.name = "fx.pipette";
    o.castShadow = false;
  }
  pipette.add(bulb, tube, fluid);
  live.overlay.add(pipette);
  const drop = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), fxMat(DNA.violet, 2.6));
  drop.name = "fx.drop";
  live.overlay.add(drop);
  const keys = new THREE.Group();
  keys.name = "fx.keys";
  const keyCells: THREE.Mesh[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 4; c++) {
      const kbox = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.026), fxMat(DNA.cyan, 1.0, 0.8));
      kbox.position.set(-0.084 + c * 0.056, 0.035 - r * 0.035, 0);
      kbox.name = "fx.keys";
      keys.add(kbox);
      keyCells.push(kbox);
    }
  const readout = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.012), fxMat(DNA.yellow, 2.2));
  readout.position.set(0, 0.062, 0);
  readout.name = "fx.keys.readout";
  keys.add(readout);
  live.overlay.add(keys);
  keys.rotation.x = -DNA.screen.tilt;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 1, 12, 1, true), fxMat(DNA.cyan, 1.4, 0.35));
  beam.name = "fx.keys.beam";
  (beam.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  live.overlay.add(beam);
  const base = screenPoint(live.place, 0, 0, 0.003);
  const placeKeys = (raise: number) => {
    const p = padPoint(live.place, 0, 0, 0.003, raise);
    keys.position.set(p[0], p[1], p[2]);
    const h = Math.max(0.01, p[1] - base[1]);
    beam.scale.y = h;
    beam.position.set((p[0] + base[0]) / 2, base[1] + h / 2, (p[2] + base[2]) / 2);
    beam.rotation.x = Math.atan2(p[2] - base[2], h);
  };
  const keyHit = KEYS.map(([x, y]) => keyCells.reduce((a, b) => (Math.hypot(b.position.x - x, b.position.y - y) < Math.hypot(a.position.x - x, a.position.y - y) ? b : a)));
  const tint = (o: THREE.Mesh, color: string, glow: number) => {
    const mat = o.material as THREE.MeshStandardMaterial;
    mat.color.set(color);
    mat.emissive.set(color);
    mat.emissiveIntensity = glow;
  };
  return (st: FxState) => {
    for (const g of glows) g.visible = false;
    eye.visible = ruler.visible = pipette.visible = drop.visible = keys.visible = beam.visible = false;
    for (const b of bands) b.visible = false;
    for (const c of clips) c.visible = false;
    let extra = 0;
    const on = effect(st);
    const t = st.phase === "loop" ? st.t : 0;
    const light = (k: number, color: string, level: number) => {
      const g = glows[k];
      if (level <= 0.01) return;
      g.visible = true;
      const mat = g.material as THREE.MeshStandardMaterial;
      mat.color.set(color);
      mat.emissive.set(color);
      fade(g, Math.min(1, level));
    };
    if (st.move && st.phase !== "idle" && on > 0) {
      if (st.move === "dna_overview") {
        extra = st.phase === "loop" ? sg * overviewSpin(t) : 0;
        const sweep = st.phase === "loop" ? ramp(t, 0.8, 2.7) : 0;
        const fadeAll = st.phase === "loop" ? 1 - ramp(t, 3.0, 3.5) : 0;
        for (let k = 0; k < HELIX.steps; k++) light(k, DNA.cyan, on * fadeAll * Math.min(1, Math.max(0, sweep * (HELIX.steps + 3) - k) / 3));
      }
      if (st.move === "dna_traits") {
        const rung = pick(DNA.traitRungs, st.cycle);
        const shown = st.phase === "loop" ? ramp(t, 0.6, 1.0) * (1 - ramp(t, 2.6, 3.0)) : 0;
        light(rung, DNA.yellow, on * shown);
        band(0, rung, DNA.yellow, on * shown);
        const ic = st.cycle % 2 === 0 ? eye : ruler;
        if (shown > 0) {
          ic.visible = true;
          ic.position.copy(aroundLocal(live.place, s, sg * DNA.iconAngle, rungY(rung) + 0.1, DNA.iconR));
          ic.scale.setScalar(DNA.iconScale * (0.6 + 0.4 * shown));
          live.root.updateMatrixWorld(true);
          ic.lookAt(ic.getWorldPosition(new THREE.Vector3()).add(ISO));
          fade(ic, shown * on);
        }
      }
      if (st.move === "dna_health_risks") {
        const focus = st.phase === "loop" ? riskFocus(t) : -1;
        DNA.riskRungs.forEach((k, i) => {
          const blink = 0.2 + 0.8 * Math.max(0, Math.min(1, 0.5 + 1.6 * Math.sin(st.time * 6.5 + i * 2.1)));
          const level = on * blink * (focus === i ? 1 : 0.75);
          light(k, DNA.yellow, level);
          band(i, k, DNA.yellow, level * (focus === i ? 1 : 0.5));
        });
      }
      if (st.move === "dna_clinvar") {
        const pulse = 0.55 + 0.45 * Math.sin(st.time * 5);
        DNA.clinvarRungs.forEach((k, i) => {
          light(k, DNA.red, on * pulse);
          band(i, k, DNA.red, on * pulse * 0.8);
        });
        const { i, local } = clipBeat(t);
        const end = st.phase === "loop" && t > DNA.clinvar - 0.4;
        const palm = palmLocal(live.place, st, camSide(s.poseLook));
        clips.forEach((c, j) => {
          const placed = st.phase === "loop" && (end || j < i || (j === i && local >= 0.62));
          const carrying = st.phase === "loop" && !end && j === i && local < 0.62;
          if (placed) {
            c.visible = true;
            const p = aroundLocal(live.place, s, sg * DNA.clipAngles[j], rungY(DNA.clinvarRungs[j]) + 0.02, HELIX.tubeR + 0.014);
            c.position.copy(p);
            c.rotation.set(0, Math.atan2(p.x, p.z), 0);
            fade(c, on * (1 - ramp(t, DNA.clinvar - 0.4, DNA.clinvar - 0.05)));
          } else if (carrying && palm) {
            const k = ramp(local, 0.05, 0.2);
            if (k > 0) {
              c.visible = true;
              c.position.copy(palm).add(new THREE.Vector3(0, 0.02, 0));
              const p = aroundLocal(live.place, s, sg * DNA.clipAngles[j], 1, 1);
              c.rotation.set(0, Math.atan2(p.x, p.z), 0);
              fade(c, on * k);
            }
          }
        });
      }
      if (st.move === "dna_drug_response") {
        const rung = pick(DNA.drugRungs, st.cycle);
        const palm = palmLocal(live.place, st, camSide(s.poseLook));
        const d = st.phase === "loop" ? drugBeat(t) : { k: 0, squeeze: 0, drop: 0 };
        if (palm) {
          pipette.visible = true;
          pipette.position.copy(palm).add(new THREE.Vector3(0, -0.05, 0));
          const p = aroundLocal(live.place, s, sg * DNA.drugAngle, 1, 1);
          pipette.rotation.set(0, Math.atan2(p.x, p.z), 0);
          pipette.rotateX(-0.25);
          bulb.scale.set(1 + 0.25 * d.squeeze, 1.3 - 0.35 * d.squeeze, 1 + 0.25 * d.squeeze);
          fade(pipette, on);
        }
        if (st.phase === "loop") {
          if (d.drop > 0 && d.drop < 1 && palm) {
            drop.visible = true;
            const tip = aroundLocal(live.place, s, sg * DNA.drugAngle, rungY(rung) + 0.1, HELIX.tubeR + 0.012);
            const from = palm.clone().add(new THREE.Vector3(0, -0.14, 0));
            drop.position.copy(from.lerp(tip, d.drop * d.drop));
            fade(drop, 1);
          }
          const react = st.cycle % 2 === 0;
          const spread = ramp(t, 1.35, 2.2) * (1 - ramp(t, 2.45, DNA.drug));
          if (react) {
            for (let k = rung - 4; k <= rung + 4; k++) if (k >= 0 && k < HELIX.steps) light(k, k === rung ? DNA.violet : DNA.lavender, on * Math.max(0, spread * 5 - Math.abs(k - rung)));
            band(0, rung, DNA.violet, on * spread);
          } else {
            light(rung, DNA.lavender, on * bump(t, 1.35, 2.1) * 0.8);
            band(0, rung, "#3a3f4a", on * spread * 0.7);
          }
        }
      }
      if (st.move === "dna_lookup") {
        const rung = pick(DNA.lookupRungs, st.cycle);
        placeKeys(smooth(on));
        keys.visible = true;
        fade(keys, on);
        fade(beam, on * 0.8);
        const tap = st.phase === "loop" ? lookupTap(live.place, t).key : -1;
        for (const kc of keyCells) tint(kc, DNA.cyan, 0.9);
        if (tap >= 0) tint(keyHit[tap], DNA.yellow, 3);
        readout.scale.x = st.phase === "loop" ? Math.max(0.02, Math.min(1, (t - 0.65) / 0.9)) * (1 - ramp(t, 2.9, DNA.lookup)) : 0.02;
        if (st.phase === "loop") {
          extra = lookupSpin(t);
          const stop = ramp(t, 2.45, 2.75) * (1 - ramp(t, 2.95, DNA.lookup - 0.02));
          light(rung, DNA.yellow, on * stop);
          band(0, rung, DNA.yellow, on * stop);
        }
      }
    }
    const angle = st.time * HELIX.spin;
    for (const o of spinning) o.rotation.y = angle + extra;
    helix.rotation.y = angle + extra;
  };
}

export const DNA_KIT: Kit = { kind: "dna_helix", moves: [overview, traits, risks, clinvar, drug, lookup].map((m) => ({ ...m, face: m === lookup ? DNA.lookFace : DNA.face })), fx: dnaFx };
