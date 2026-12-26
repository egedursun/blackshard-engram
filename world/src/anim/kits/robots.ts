import * as THREE from "three";
import { buildModel, decorPlacements, placed } from "../../items/catalog";
import { ARM_OPEN, BAY_PLATE, BAY_SHAFT_R, BAY_STAND_Z, LEVER_LEN, LEVER_TILT } from "../../items/robots";
import type { Placement } from "../../items/spec";
import { fxMat, halo, setHalo } from "../../fx/glow";
import { forwardOf } from "../../layout";
import type { Frame } from "../frame";
import { BAYS, DOCK_BACK, dockedAt } from "../bays";
import { angleLerp } from "../path";
import { nudge } from "../stance";
import { atPose, body, bump, clamp01, hand, lean, look, ramp, rightDir, spotOf, standing, stepBetween } from "./kit";
import { toRoot } from "../frame";
import { BRAND } from "../../scene/theme";
import type { Ctx, FxState, Kit, Live, MoveDef, Origin, Phase, Spot } from "./types";
import * as Facet from "../../items/facet";

export const DOCK = {
  back: DOCK_BACK,
  closed: (-35 * Math.PI) / 180,
  open: ARM_OPEN,
  out: { loop: 2.0, exit: 0.4, eyes: [0, 0.5] as const, arms: [0.3, 0.9] as const, step: [0.95, 1.9] as const },
  into: { loop: 2.6, exit: 0.4, turn: [0, 0.9] as const, back: [0.9, 1.6] as const, arms: [1.6, 2.1] as const, eyes: [2.0, 2.5] as const },
  liftUp: { loop: 4.6, exit: 1.6, down: [0.3, 1.1] as const, rise: [1.5, 3.1] as const, eyes: [3.1, 3.5] as const, shake: [3.5, 4.0] as const, step: [4.0, 4.5] as const, step0: 0.25 },
  liftDown: { loop: 3.6, exit: 1.6, arms: [0, 0.5] as const, step: [0.4, 1.2] as const, bow: [1.2, 1.6] as const, sink: [1.6, 3.0] as const, back: [3.0, 3.6] as const },
  depth: 2.4,
  shaft: BAY_SHAFT_R,
  beam: 2.2,
  ring: 0.92,
  charge: BRAND.success,
  blue: BRAND.cyan,
  shake: 0.06,
  bow: 0.32,
};

export const STATION = {
  turn: 2.5,
  exit: 0.9,
  reach: [0.2, 0.7] as const,
  pull: [0.7, 1.3] as const,
  hold: [1.3, 1.9] as const,
  release: [1.9, 2.4] as const,
  raised: 0.22,
  enter: 0.9,
  step: { ahead: 0.3, side: 0.25 },
  lean: 0.25,
};

function docked(s: Spot): Origin {
  return dockedAt(s);
}

function robotAt(o: Origin, t: number, eyes: number): Frame {
  const f = standing(o.x, o.y, o.heading, t);
  f.eyes = eyes;
  return f;
}

function once(info: { cycle: number }, t: number, span: number): number {
  return info.cycle > 0 ? span : t;
}

function walkIn(a: Origin, b: Origin, k: number, t: number, eyes: number): Frame {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, heading: a.heading };
  const f = k < 0.5 ? stepBetween(robotAt(a, t, eyes), robotAt(mid, t, eyes), k * 2) : stepBetween(robotAt(mid, t, eyes), robotAt(b, t, eyes), k * 2 - 1);
  f.eyes = eyes;
  return f;
}

const dockOut: MoveDef = {
  id: "robot_dock_out",
  group: "robot",
  item: "robot_bay",
  held: null,
  enter: 0,
  loop: DOCK.out.loop,
  exit: DOCK.out.exit,
  facing: "pose",
  placed: "item",
  startAt: (s) => docked(s),
  frame(ctx, phase, t, info) {
    const s = spotOf(ctx);
    const D = DOCK.out;
    const from = docked(s);
    const to = { x: s.pose.x, y: s.pose.y, heading: s.poseLook };
    if (phase === "exit") return robotAt(to, t, 1);
    const lt = phase === "loop" ? once(info, t, D.loop) : 0;
    const eyes = ramp(lt, D.eyes[0], D.eyes[1]);
    const f = walkIn(from, to, clamp01((lt - D.step[0]) / (D.step[1] - D.step[0])), lt, eyes);
    const wake = bump(lt, D.eyes[0], D.eyes[1] + 0.3);
    nudge(f.body, "head", -0.08 * wake);
    return f;
  },
};

const dockIn: MoveDef = {
  id: "robot_dock_in",
  group: "robot",
  item: "robot_bay",
  held: null,
  enter: 0,
  loop: DOCK.into.loop,
  exit: DOCK.into.exit,
  facing: "free",
  placed: "item",
  startAt: (s) => ({ x: s.pose.x, y: s.pose.y, heading: s.poseLook + Math.PI }),
  frame(ctx, phase, t, info) {
    const s = spotOf(ctx);
    const D = DOCK.into;
    const home = docked(s);
    const facingBay = { x: s.pose.x, y: s.pose.y, heading: s.poseLook + Math.PI };
    const turned = { x: s.pose.x, y: s.pose.y, heading: s.poseLook };
    if (phase === "exit") return robotAt(home, t, 0);
    const lt = phase === "loop" ? once(info, t, D.loop) : 0;
    const eyes = 1 - ramp(lt, D.eyes[0], D.eyes[1]);
    if (lt < D.turn[1]) {
      const k = ramp(lt, D.turn[0], D.turn[1]);
      const f = stepBetween(robotAt(facingBay, lt, eyes), robotAt({ ...turned, heading: angleLerp(facingBay.heading, turned.heading, 0.5) }, lt, eyes), Math.min(1, k * 2));
      f.heading = angleLerp(facingBay.heading, turned.heading, k);
      f.eyes = eyes;
      return f;
    }
    const f = walkIn(turned, home, clamp01((lt - D.back[0]) / (D.back[1] - D.back[0])), lt, eyes);
    const settle = bump(lt, D.arms[0], D.eyes[1]);
    nudge(f.body, "head", 0.06 * settle);
    return f;
  },
};

const liftUp: MoveDef = {
  id: "robot_lift_up",
  group: "robot",
  item: "robot_bay",
  held: null,
  enter: 0,
  loop: DOCK.liftUp.loop,
  exit: DOCK.liftUp.exit,
  exitBlend: 0.01,
  facing: "pose",
  placed: "item",
  allow: [{ body: /./, part: /^(floor|bay\.|lift\.)/ }],
  frame(ctx, phase, t, info) {
    const s = spotOf(ctx);
    const D = DOCK.liftUp;
    const f0 = forwardOf(s.poseLook);
    const out = { x: s.pose.x + f0.x * D.step0, y: s.pose.y + f0.y * D.step0, heading: s.poseLook };
    const pad = { x: s.pose.x, y: s.pose.y, heading: s.poseLook };
    if (phase === "exit") {
      const from = info.from;
      if (!from || (from.rootY ?? 0) >= 0) return robotAt(out, t, 1);
      const f = robotAt({ x: from.x, y: from.y, heading: from.heading }, t, 1);
      f.rootY = (from.rootY ?? 0) * (1 - Math.min(1, t / D.exit));
      return f;
    }
    const lt = phase === "loop" ? once(info, t, D.loop) : 0;
    const eyes = ramp(lt, D.eyes[0], D.eyes[1]);
    const f = stepBetween(robotAt(pad, lt, eyes), robotAt(out, lt, eyes), ramp(lt, D.step[0], D.step[1]));
    f.eyes = eyes;
    f.rootY = liftY(lt);
    f.opacity = lt < D.rise[0] ? 0 : 1;
    const shake = bump(lt, D.shake[0], D.shake[1]) * Math.sin(lt * 40);
    nudge(f.body, "chest", 0, DOCK.shake * shake, 0);
    nudge(f.body, "head", 0, -1.5 * DOCK.shake * shake, 0);
    return f;
  },
};

function liftY(lt: number): number {
  const D = DOCK.liftUp;
  return -DOCK.depth * (1 - ramp(lt, D.rise[0], D.rise[1]));
}

function sinkY(lt: number): number {
  const D = DOCK.liftDown;
  return -DOCK.depth * ramp(lt, D.sink[0], D.sink[1]);
}

const liftDown: MoveDef = {
  id: "robot_lift_down",
  group: "robot",
  item: "robot_bay",
  held: null,
  enter: 0,
  loop: DOCK.liftDown.loop,
  exit: DOCK.liftDown.exit,
  facing: "pose",
  placed: "item",
  allow: [{ body: /./, part: /^(floor|bay\.|lift\.)/ }],
  startAt: (s) => docked(s),
  frame(ctx, phase, t, info) {
    const s = spotOf(ctx);
    const D = DOCK.liftDown;
    const home = docked(s);
    const pad = { x: s.pose.x, y: s.pose.y, heading: s.poseLook };
    if (phase === "exit" && info.from && (info.from.rootY ?? 0) < 0 && (info.from.rootY ?? 0) > -DOCK.depth) {
      const f = robotAt({ x: info.from.x, y: info.from.y, heading: info.from.heading }, t, 0);
      const y0 = info.from.rootY ?? 0;
      f.rootY = y0 + (-DOCK.depth - y0) * Math.min(1, t / D.exit);
      f.opacity = t >= D.exit ? 0 : 1;
      return f;
    }
    const lt = phase === "loop" ? once(info, t, D.loop) : phase === "exit" ? D.loop : 0;
    const f = walkIn(home, pad, clamp01((lt - D.step[0]) / (D.step[1] - D.step[0])), lt, 0);
    const bow = ramp(lt, D.bow[0], D.bow[1]);
    nudge(f.body, "neck", 0.4 * DOCK.bow * bow);
    nudge(f.body, "head", 0.6 * DOCK.bow * bow);
    f.rootY = sinkY(lt);
    f.opacity = lt >= D.sink[1] ? 0 : 1;
    f.eyes = 0;
    return f;
  },
};

function armAngle(move: string | null, phase: Phase | "idle", t: number, cycle: number): number {
  const lt = phase === "loop" ? (cycle > 0 ? Infinity : t) : phase === "exit" ? Infinity : 0;
  const open = DOCK.open;
  const closed = DOCK.closed;
  if (move === "robot_dock_out") return closed + (open - closed) * ramp(Math.min(lt, DOCK.out.loop), DOCK.out.arms[0], DOCK.out.arms[1]);
  if (move === "robot_dock_in") return open + (closed - open) * ramp(Math.min(lt, DOCK.into.loop), DOCK.into.arms[0], DOCK.into.arms[1]);
  if (move === "robot_lift_down") return closed + (open - closed) * ramp(Math.min(lt, DOCK.liftDown.loop), DOCK.liftDown.arms[0], DOCK.liftDown.arms[1]);
  return open;
}

function padY(move: string | null, phase: Phase | "idle", t: number, cycle: number): number {
  const lt = phase === "loop" ? (cycle > 0 ? Infinity : t) : phase === "exit" ? Infinity : 0;
  if (move === "robot_lift_up") {
    const D = DOCK.liftUp;
    const down = -DOCK.depth * ramp(lt, D.down[0], D.down[1]);
    return lt < D.rise[0] ? down : liftY(Math.min(lt, D.loop));
  }
  if (move === "robot_lift_down") {
    const D = DOCK.liftDown;
    if (lt < D.sink[1]) return sinkY(lt);
    return -DOCK.depth * (1 - ramp(Math.min(lt, D.loop), D.back[0], D.back[1]));
  }
  return 0;
}

export function bayState(st: Pick<FxState, "move" | "phase" | "t" | "cycle">): { arms: number; pad: number; charge: number; shaft: number } {
  const pad = padY(st.move, st.phase, st.t, st.cycle);
  const arms = armAngle(st.move, st.phase, st.t, st.cycle);
  const charge = st.move === "robot_dock_in" ? ramp(st.phase === "loop" && st.cycle === 0 ? st.t : Infinity, DOCK.into.eyes[0], DOCK.into.eyes[1]) : st.move === "robot_dock_out" || st.move === "robot_lift_down" ? 1 - ramp(st.phase === "loop" && st.cycle === 0 ? st.t : Infinity, 0, 0.5) : 1;
  return { arms, pad, charge, shaft: clamp01(-pad / 0.08) };
}

export function chargerFor(p: Placement): Placement | null {
  const cx = (p.box[0] + p.box[2]) / 2;
  const cy = (p.box[1] + p.box[3]) / 2;
  let best: Placement | null = null;
  let bd = Infinity;
  for (const d of decorPlacements()) {
    if (d.kind !== "sarj") continue;
    const dd = Math.hypot((d.box[0] + d.box[2]) / 2 - cx, (d.box[1] + d.box[3]) / 2 - cy);
    if (dd < bd) {
      bd = dd;
      best = d;
    }
  }
  return best;
}

function bayBuild(p: Placement) {
  const c = chargerFor(p);
  const model = buildModel(p);
  const extras = c ? [placed(c)] : [];
  return { model, extras, owners: c ? [c.id] : [] };
}

function bayFx(live: Live) {
  const pivots: { g: THREE.Group; sx: number }[] = [];
  const charger = live.extras[0];
  if (charger) {
    charger.updateMatrixWorld(true);
    const arms = live.parts("charger.arm").concat(live.parts("charger.pad"));
    const byHinge = new Map<string, THREE.Group>();
    for (const hinge of live.parts("charger.hinge")) {
      const parent = hinge.parent!;
      const g = new THREE.Group();
      g.name = "fx.arm.pivot";
      g.position.copy(hinge.position);
      parent.add(g);
      byHinge.set(hinge.uuid, g);
      pivots.push({ g, sx: Math.sign(hinge.position.x) });
    }
    for (const a of arms) {
      const parent = a.parent!;
      let best: THREE.Group | null = null;
      let bd = Infinity;
      for (const { g } of pivots) {
        if (g.parent !== parent) continue;
        const d = g.position.distanceTo(a.position);
        if (d < bd) {
          bd = d;
          best = g;
        }
      }
      best?.attach(a);
    }
  }
  const lift = live.part("bay.lift");
  const liftY0 = lift ? lift.position.y : 0;
  const ring = live.part("glow.ring");
  const core = live.part("glow.core");
  const shaft = new THREE.Mesh(Facet.disc(DOCK.shaft, 40), new THREE.MeshBasicMaterial({ color: "#0b1320" }));
  shaft.rotation.x = -Math.PI / 2;
  shaft.position.set(0, BAY_PLATE + 0.004, BAY_STAND_Z);
  shaft.name = "fx.shaft";
  shaft.renderOrder = 1;
  live.overlay.add(shaft);
  const glow = halo(DOCK.blue);
  glow.name = "glow.shaft";
  glow.scale.set(DOCK.shaft * 2.6, DOCK.shaft * 2.6, 1);
  glow.position.set(0, BAY_PLATE + 0.006, BAY_STAND_Z);
  live.overlay.add(glow);
  const beam = new THREE.Mesh(Facet.cylinder(DOCK.shaft * DOCK.ring, DOCK.shaft * DOCK.ring, DOCK.beam, 32, 1, true), fxMat(DOCK.blue, 1.4, 0.34));
  beam.name = "fx.beam";
  beam.position.set(0, DOCK.beam / 2, BAY_STAND_Z);
  (beam.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  live.overlay.add(beam);
  const rims = [0, 1].map(() => {
    const m = new THREE.Mesh(Facet.band(DOCK.shaft * DOCK.ring, 0.012, 48), fxMat(DOCK.blue, 2.4));
    m.rotation.x = Math.PI / 2;
    m.name = "fx.beam.rim";
    live.overlay.add(m);
    return m;
  });
  const lamp = live.part("glow.charge") as THREE.Mesh | null;
  const lampMat = lamp ? (lamp.material as THREE.MeshStandardMaterial) : null;
  return (st: FxState) => {
    const b = bayState(st);
    for (const p of pivots) p.g.rotation.y = p.sx * (b.arms - DOCK.open);
    if (lift) {
      lift.position.y = liftY0 + b.pad;
      lift.visible = b.pad > -0.02;
    }
    if (ring) ring.visible = b.shaft < 0.5;
    if (core) core.visible = b.shaft < 0.5;
    shaft.visible = b.shaft > 0.01;
    shaft.scale.setScalar(Math.max(0.01, b.shaft));
    setHalo(glow, 0.9 * b.shaft);
    beam.visible = b.shaft > 0.05;
    beam.scale.set(1, Math.max(0.01, b.shaft), 1);
    beam.position.y = (DOCK.beam * b.shaft) / 2;
    rims.forEach((m, i) => {
      m.visible = beam.visible;
      m.position.set(0, i ? DOCK.beam * b.shaft : 0.02, BAY_STAND_Z);
    });
    if (lampMat) lampMat.emissiveIntensity = 0.2 + 1.4 * b.charge;
  };
}

function leverPoint(s: Spot, angle: number): [number, number, number] {
  const lx = s.place.w / 2 - 0.135 - 0.02;
  const pivotY = 0.74 + 0.07;
  const r = LEVER_LEN + 0.02;
  return s.model(lx, pivotY + Math.cos(angle) * r, 0.04 + Math.sin(angle) * r);
}

export function leverAngle(phase: Phase | "idle", t: number): number {
  if (phase !== "loop") return LEVER_TILT;
  const S = STATION;
  const up = ramp(t, S.pull[0], S.pull[1]) * (1 - ramp(t, S.release[0], S.release[1]));
  return LEVER_TILT + (S.raised - LEVER_TILT) * up;
}

const agentRun: MoveDef = {
  id: "agent_run",
  group: "tool",
  item: "robot_station",
  held: null,
  enter: STATION.enter,
  loop: STATION.turn,
  exit: STATION.exit,
  facing: "pose",
  exitBlend: 0.3,
  allow: [{ body: /^(hand|forearm)\./, part: /^lever\.(knob|handle)$/ }],
  beats: [{ id: "lever", at: STATION.pull[1] }],
  frame(ctx: Ctx, phase: Phase, t: number) {
    const s = spotOf(ctx);
    const S = STATION;
    const fw = forwardOf(s.poseLook);
    const rt = rightDir(s.poseLook);
    const side = Math.sign(toRoot({ x: s.pose.x, y: s.pose.y, heading: s.poseLook }, leverPoint(s, LEVER_TILT))[0]) || -1;
    const near = { x: s.pose.x + fw.x * S.step.ahead - rt.x * side * S.step.side, y: s.pose.y + fw.y * S.step.ahead - rt.y * side * S.step.side };
    const handSide = side > 0 ? "L" : "R";
    const other = side > 0 ? "R" : "L";
    const work = (lt: number) => {
      const f = lean(standing(near.x, near.y, s.poseLook, lt), S.lean);
      const a = leverAngle("loop", lt);
      const grip = ramp(lt, S.reach[0], S.reach[1]) * (1 - ramp(lt, S.release[0], S.release[1] + 0.3));
      f.hands[handSide] = hand(leverPoint(s, a), grip, { elbow: [side * 0.8, -1, -0.2], wrist: [0.3, 0, -side * 0.2] });
      f.hands[other] = hand(body(f, [-side * 0.19, 0.93, 0.06]), 1, { elbow: [-side * 0.8, -1, -0.4] });
      const watch = bump(lt, S.hold[0], S.turn);
      look(f, s.model(0, 1.15, -0.2), 0.5 + 0.3 * watch);
      return f;
    };
    if (phase === "loop") return work(t);
    const rest = atPose(s, t);
    if (phase === "enter") return stepBetween(rest, work(0), t / S.enter);
    return stepBetween(work(0), rest, t / S.exit);
  },
};

function stationFx(live: Live) {
  const lever = live.part("lever");
  const dots = live.parts("face.robot") as THREE.Mesh[];
  return (st: FxState) => {
    if (lever) lever.rotation.x = st.move === "agent_run" ? leverAngle(st.phase, st.t) : LEVER_TILT;
    const on = st.move === "agent_run" && st.phase === "loop" ? ramp(st.t, STATION.pull[1] - 0.1, STATION.pull[1] + 0.3) : 0;
    dots.forEach((d, i) => {
      const m = d.material as THREE.MeshStandardMaterial;
      if (m.userData.base === undefined) m.userData.base = m.emissiveIntensity;
      m.emissiveIntensity = (m.userData.base as number) * (1 + 1.5 * on * (0.6 + 0.4 * Math.sin(st.time * 6 + i)));
    });
  };
}

export const ROBOT_SPOT_KINDS = ["robot_bay", "robot_station"];
export { BAYS, dockedAt };

export const KITS: Kit[] = [
  { kind: "robot_bay", moves: [dockOut, dockIn, liftUp, liftDown], fx: bayFx, build: bayBuild },
  { kind: "robot_station", face: 1, moves: [agentRun], fx: stationFx },
];

