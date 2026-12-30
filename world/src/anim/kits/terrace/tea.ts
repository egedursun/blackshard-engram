import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { TEA_BREW, TERRACE_PROPS, brewKind, terraceLevel } from "../../../fx/props/terrace";
import { TERRACE_ITEMS } from "../../../items/terrace";
import type { Frame } from "../../frame";
import type { Aim, Grip, Hold } from "../../face";
import { bow } from "../salon/common";
import type { FxState, Kit, Live } from "../types";
import { fadeHeld, lookTo, reachTo, seg, smooth, stand } from "../private/util";
import { holdAt, hump, liftFoot, mix3 } from "./common";
import { flowOf, heldSpout, pourStream } from "../../../fx/pour";
import { DRINKING, baseOn, carrySaucer, carrying, drinkEnter, drinkExit, drinkFrame, drinkPhases, restPalms, vesselHold, type DrinkGeo, type DrinkSpec } from "./drink";

const S = TERRACE_ITEMS.samovar;
const top = TERRACE_ITEMS.counter;
const glass = TERRACE_PROPS.teaGlass;
const pot = TERRACE_PROPS.demlik;

export const TEA = {
  prepMarks: [0, 0.7, 1.5, 2.3, 3.5, 4.2, 5.5, 6.4],
  walk: 2.2,
  via: [] as [number, number][],
  bow: 0.3,
  closer: 0.11,
  brew: 0.35,
  full: 0.85,
  tilt: 1.0,
  rimUp: 0.05,
  spoutGap: 0.075,
  pinch: 0.06,
  pick: 0.03,
  grip: { tip: [0, glass.h, -glass.rim], axis: [0, 1, 0], up: [0, 0, -1], grip: [0.032, 0.035, 0] } as Grip,
  near: { point: "mouth", axis: [0, 1, -0.15], up: [0, 0, -1], shift: [0, -0.04, 0.04] } as Aim,
  lips: { point: "mouth", axis: [0, 0.7, -0.7], up: [0, 0, -1] } as Aim,
  potTip: [0, pot.h * 0.45 + 0.018, pot.r + 0.045] as Vec3,
  potGrip: [0, pot.h * 0.5, -pot.r - 0.035] as Vec3,
  flow: [0.6, 0.9] as [number, number],
  inGlass: 0.6,
  brewTone: "#7a2e12",
  waterTone: "#c9e8f2",
  elbowR: [-0.9, -0.6, -0.1] as Vec3,
};

const C = TEA;

function local(g: DrinkGeo, x: number, y: number, z: number): Vec3 {
  return g.s.model(x, y, z);
}

function trayPalm(g: DrinkGeo): Vec3 {
  const p = local(g, S.mine[0], top + 0.012, S.mine[1]);
  return [p[0], p[1] + C.pinch, p[2]];
}

function tapPalm(g: DrinkGeo): Vec3 {
  const tap = top + S.lift + S.tap.y;
  const p = local(g, S.under[0], 0, S.under[1]);
  return [p[0], tap - C.spoutGap - DRINKING.saucerUp - TERRACE_PROPS.saucer.h - glass.h, p[2]];
}

function holdSet(g: DrinkGeo, f: Frame, palmL: Vec3, kind: string, up: number = DRINKING.saucerUp): Frame {
  reachTo(f, "L", palmL, 1, { elbow: DRINKING.elbowL, wrist: [0, 0, -0.2] });
  const saucer: Vec3 = [palmL[0], palmL[1] + up, palmL[2]];
  const base: Vec3 = [saucer[0], saucer[1] + TERRACE_PROPS.saucer.h, saucer[2]];
  f.held = [...f.held.filter((h) => h.hand !== "L"), { kind: "tea_saucer", hand: "L", opacity: 1, at: saucer, rot: [0, 0, 0] }, holdAt(kind, f, vesselHold(g.spec, base, f.heading), "L")];
  return f;
}

function potHold(tip: Vec3 | null, origin: Vec3 | null, tilt: number): Hold {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, -Math.PI / 2, 0, "YXZ"));
  const at = origin ? new THREE.Vector3(...origin) : new THREE.Vector3(...tip!).sub(new THREE.Vector3(...C.potTip).applyQuaternion(quat));
  const grip = new THREE.Vector3(...C.potGrip).applyQuaternion(quat).add(at);
  return { at: [at.x, at.y, at.z], quat, grip: [grip.x, grip.y, grip.z] };
}

function stepIn(g: DrinkGeo, t: number, d: number, k: number): Frame {
  return liftFoot(stand({ x: g.s.pose.x + Math.sin(g.s.poseLook) * d, y: g.s.pose.y + Math.cos(g.s.poseLook) * d }, g.s.poseLook, t), k);
}

function prep(g: DrinkGeo, t: number): Frame {
  const q = seg(t, C.prepMarks);
  const lean = q.i === 0 ? smooth(q.k) : q.i === 6 ? 1 - smooth(q.k) : 1;
  const f = bow(stepIn(g, t, C.closer * lean, q.i === 0 ? q.k : q.i === 6 ? 1 - q.k : 1), C.bow * lean);
  const rest = restPalms(f);
  const potTop = local(g, S.x, top + S.lift + S.base + S.height + 0.02, S.z);
  const under = tapPalm(g);
  const rim: Vec3 = [under[0], under[1] + DRINKING.saucerUp + TERRACE_PROPS.saucer.h + glass.h, under[2]];
  const pour: Vec3 = [rim[0], rim[1] + C.rimUp, rim[2]];
  const knob = local(g, S.x, top + S.lift + S.tap.y + 0.05, S.z + S.body + 0.06);
  const tray = trayPalm(g);
  // The glass fills as it is poured into: the dark brew from the teapot to its share (with the pot's tilt), then the
  // hot water from the tap (with the tap's turn) up to the glass's tea line.
  const brew = q.i < 3 ? 0 : q.i === 3 ? TEA_BREW * smooth((q.k - 0.3) / 0.7) : TEA_BREW;
  const water = q.i < 5 ? 0 : q.i === 5 ? smooth((q.k - 0.25) / 0.6) : 1;
  const kind = water > 0 ? terraceLevel("tea_glass", TEA_BREW + (1 - TEA_BREW) * water) : brewKind(brew);
  lookTo(f, q.i === 0 ? tray : q.i === 5 ? knob : rim, 0.6);
  if (q.i === 0) {
    if (q.k < 0.85) reachTo(f, "L", mix3(rest.L, tray, q.k / 0.85, 0.05), 1, { elbow: DRINKING.elbowL });
    else holdSet(g, f, tray, kind, -C.pinch);
    return f;
  }
  if (q.i === 1) return holdSet(g, f, mix3(tray, under, q.k, 0.05), kind, -C.pinch + (C.pinch + DRINKING.saucerUp) * smooth(q.k));
  if (q.i === 2) {
    const up = potHold(null, potTop, 0);
    const wp: Vec3 = [up.grip[0], up.grip[1] + 0.08, up.grip[2] + (g.s.pose.y > up.grip[2] ? 0.26 : -0.26)];
    if (q.k < 0.6) reachTo(f, "R", q.k < 0.35 ? mix3(rest.R, wp, q.k / 0.35) : mix3(wp, up.grip, (q.k - 0.35) / 0.25), 1, { elbow: C.elbowR });
    else {
      const h = potHold(null, mix3(potTop, [potTop[0], potTop[1] + 0.08, potTop[2]], (q.k - 0.6) / 0.4), 0);
      reachTo(f, "R", h.grip, 1, { elbow: C.elbowR });
      f.held = [holdAt("demlik", f, h)];
    }
    return holdSet(g, f, under, kind);
  }
  if (q.i === 3) {
    const lifted: Vec3 = [potTop[0], potTop[1] + 0.08, potTop[2]];
    const target = potHold(pour, null, 0);
    const ahead: Vec3 = [target.at[0], lifted[1] + 0.06, target.at[2]];
    const h = q.k < 0.15 ? potHold(null, mix3(lifted, ahead, q.k / 0.15), 0) : q.k < 0.3 ? potHold(null, mix3(ahead, target.at, (q.k - 0.15) / 0.15), 0) : potHold(pour, null, C.tilt * hump(q.k, 0.3, 1));
    reachTo(f, "R", h.grip, 1, { elbow: C.elbowR });
    f.held = [holdAt("demlik", f, h)];
    return holdSet(g, f, under, kind);
  }
  if (q.i === 4) {
    const from = potHold(pour, null, 0);
    const ahead: Vec3 = [from.at[0], potTop[1] + 0.14, from.at[2]];
    const h = potHold(null, q.k < 0.5 ? mix3(from.at, ahead, q.k * 2) : mix3(ahead, potTop, (q.k - 0.5) * 2), 0);
    reachTo(f, "R", h.grip, 1, { elbow: C.elbowR });
    f.held = q.k < 0.85 ? [holdAt("demlik", f, h)] : [];
    return holdSet(g, f, under, kind);
  }
  if (q.i === 5) {
    const back = potHold(null, potTop, 0).grip;
    const turn = hump(q.k, 0.25, 0.85);
    const wp: Vec3 = [knob[0] + 0.04, back[1], knob[2] + (g.s.pose.y > knob[2] ? 0.14 : -0.14)];
    const grip = vesselHold(g.spec, baseOn(under), f.heading).grip;
    const p = q.k < 0.25 ? (q.k < 0.12 ? mix3(back, wp, q.k / 0.12) : mix3(wp, knob, (q.k - 0.12) / 0.13)) : q.k > 0.85 ? mix3(knob, grip, (q.k - 0.85) / 0.15) : knob;
    reachTo(f, "R", p, 1, { elbow: C.elbowR, twist: 0.6 * turn });
    return holdSet(g, f, under, kind);
  }
  return carrying(g.spec, f, mix3(under, carrySaucer(f), smooth(q.k), 0.04));
}

export const TEA_SPEC: DrinkSpec = {
  id: "tea",
  vessel: "tea_glass",
  levelKind: (l) => terraceLevel("tea_glass", l),
  saucer: "tea_saucer",
  prep: C.prepMarks[C.prepMarks.length - 1],
  walk: C.walk,
  via: C.via,
  grip: C.grip,
  near: C.near,
  lips: C.lips,
  setAt: S.mine,
  setUp: 0.012,
  rot: Math.PI / 2,
  prepFrame: prep,
};

export type TeaShown = { setDown: boolean; potDown: boolean; tap: number };

export function teaShown(st: FxState): TeaShown {
  const idle: TeaShown = { setDown: true, potDown: true, tap: 0 };
  if (st.move !== "tea" || st.phase === "idle") return idle;
  const p = drinkPhases(TEA_SPEC, st.phase, st.t, st.cut);
  if (p.stage === "prep") {
    const q = seg(st.t, C.prepMarks);
    return { setDown: q.i === 0 && q.k < 0.85, potDown: !(q.i === 2 && q.k >= 0.6) && q.i !== 3 && !(q.i === 4 && q.k < 0.85), tap: q.i === 5 ? hump(q.k, 0.25, 0.85) : 0 };
  }
  if (p.stage === "put") return { ...idle, setDown: p.k >= 0.65 };
  if (p.stage === "step") return idle;
  return { ...idle, setDown: false };
}

function teaFx(live: Live) {
  const set = live.part("samovar.mine");
  const potParts = ["samovar.pot", "samovar.potband", "samovar.potspout"].map((n) => live.part(n)).filter((x): x is THREE.Object3D => !!x);
  const knob = live.parts("samovar.knob")[0] ?? null;
  const spoutPart = live.part("samovar.spout");
  live.root.updateMatrixWorld(true);
  const box = spoutPart ? new THREE.Box3().setFromObject(spoutPart) : null;
  const tap = box ? new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2) : null;
  const fromPot = pourStream(live, "fx.tea.stream", C.brewTone);
  const fromTap = pourStream(live, "fx.samovar.stream", C.waterTone);
  return (st: FxState) => {
    const v = teaShown(st);
    if (set) set.visible = v.setDown;
    for (const o of potParts) o.visible = v.potDown;
    if (knob) knob.rotation.z = 1.2 * v.tap;
    const tea = st.move === "tea";
    const glassAt = tea ? heldSpout(st.actor, /^tea_glass/, [0, glass.h * C.inGlass, 0]) : null;
    const spout = tea ? heldSpout(st.actor, "demlik", C.potTip) : null;
    fromPot.set(spout && glassAt ? spout.at : null, glassAt?.at.y ?? 0, spout ? flowOf(spout.tilt, C.flow[0], C.flow[1]) : 0);
    fromTap.set(glassAt ? tap : null, glassAt?.at.y ?? 0, v.tap);
  };
}

export const TEA_KITS: Kit[] = [
  {
    kind: "samovar",
    moves: [
      {
        id: "tea",
        group: "idle_time",
        item: "samovar",
        held: "tea_glass",
        enter: drinkEnter(TEA_SPEC),
        loop: DRINKING.loopMarks[DRINKING.loopMarks.length - 1],
        exit: drinkExit(TEA_SPEC),
        stops: ["samovar", "samovar.alt", "samovar"],
        facing: "free",
        allow: [
          { body: /^hand\.[LR]$/, part: /^(samovar\.(mine|glass|tray|pot|potband|potspout|knob|tap|spout|crown|sugar)|samovar_counter\.top|fx\.samovar\.fill)/ },
          { body: /^(hips|thigh\.[LR]|spine)$/, part: /^tea_bench\.(cushion|pillow|border)$/ },
        ],
        frame: fadeHeld(drinkFrame(TEA_SPEC)),
      },
    ],
    fx: teaFx,
  },
];
