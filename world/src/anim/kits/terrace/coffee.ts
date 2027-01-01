import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { TERRACE_PROPS, TERRACE_STEPS, TERRACE_TONES, coffeeCupInner, terraceLevel } from "../../../fx/props/terrace";
import { CEZVE_LIP, cezveBrew, cezveHandleEnd } from "./cezve";
import { G, mat } from "../../../items/kit";
import { TERRACE_ITEMS } from "../../../items/terrace";
import type { Frame } from "../../frame";
import type { Aim, Grip, Hold } from "../../face";
import { bow } from "../salon/common";
import type { FxState, Kit, Live } from "../types";
import { FADE, fadeHeld, lookTo, reachTo, seg, smooth, stand } from "../private/util";
import { flowOf, heldSpout, pourStream } from "../../../fx/pour";
import { holdAt, hump, liftFoot, mix3 } from "./common";
import { DRINKING, carrySaucer, carrying, drinkEnter, drinkExit, drinkFrame, drinkPhases, restPalms, vesselHold, type DrinkGeo, type DrinkSpec } from "./drink";

const Q = TERRACE_ITEMS.stove;
const top = TERRACE_ITEMS.counter;
const cup = TERRACE_PROPS.cup;

export const COFFEE_T = {
  prepMarks: [0, 0.8, 1.6, 4.0, 4.6, 5.4, 6.6, 7.4, 8.3],
  walk: 2.8,
  via: [[0.33, -1.0]] as [number, number][],
  bow: 0.3,
  closer: 0.11,
  circle: 0.018,
  turns: 3,
  lift: 0.1,
  tilt: 1.7,
  pourUp: 0.05,
  flow: [1.2, 1.6] as [number, number],
  inCup: 0.6,
  stream: "#3b2414",
  steady: { side: 0.075, up: 0.05 },
  // The cezve's coffee (of its fill line) in the sand before it brews, rising to the line as it foams up.
  foam: [0.45, 1] as [number, number],
  handle: cezveHandleEnd() as Vec3,
  lip: CEZVE_LIP as Vec3,
  grip: { tip: [0, cup.h, -cup.r], axis: [0, 1, 0], up: [0, 0, -1], grip: [0.022, 0.02, -0.01] } as Grip,
  near: { point: "mouth", axis: [0, 1, -0.15], up: [0, 0, -1], shift: [0, -0.04, 0.04] } as Aim,
  lips: { point: "mouth", axis: [0, 0.65, -0.75], up: [0, 0, -1] } as Aim,
  elbowR: [-0.9, -0.6, -0.1] as Vec3,
};

const C = COFFEE_T;

function at(g: DrinkGeo, x: number, y: number, z: number): Vec3 {
  return g.s.model(x, y, z);
}

function stepIn(g: DrinkGeo, t: number, d: number): Frame {
  return stand({ x: g.s.pose.x + Math.sin(g.s.poseLook) * d, y: g.s.pose.y + Math.cos(g.s.poseLook) * d }, g.s.poseLook, t);
}

export function cezveLocal(k: { slide: number; stir: number; sink: number }): Vec3 {
  const x = Q.rest[0] + (Q.heat[0] - Q.rest[0]) * k.slide;
  const z = Q.rest[1] + (Q.heat[1] - Q.rest[1]) * k.slide;
  const a = k.stir * Math.PI * 2 * C.turns;
  const r = C.circle * Math.sin(Math.PI * Math.min(1, k.stir));
  return [x + Math.cos(a) * r - r, top + Q.tray.sand - Q.sink - k.sink, z + Math.sin(a) * r];
}

// Slid over to the hottest sand, the cezve is pushed deeper in (items/terrace.ts stove.bury), upright, its handle clear.
function inSand(st: { i: number; k: number }): { slide: number; stir: number; sink: number } {
  if (st.i === 0) return { slide: 0, stir: 0, sink: 0 };
  if (st.i === 1) return { slide: smooth(st.k), stir: 0, sink: Q.bury * smooth(st.k) };
  if (st.i === 2) return { slide: 1, stir: st.k, sink: Q.bury };
  return { slide: 1, stir: 0, sink: Q.bury };
}

function pourHold(target: Vec3 | null, origin: Vec3 | null, tilt: number, yaw: number): Hold {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, yaw, 0, "YXZ"));
  const a = origin ? new THREE.Vector3(...origin) : new THREE.Vector3(...target!).sub(new THREE.Vector3(...C.lip).applyQuaternion(quat));
  const grip = new THREE.Vector3(...C.handle).applyQuaternion(quat).add(a);
  return { at: [a.x, a.y, a.z], quat, grip: [grip.x, grip.y, grip.z] };
}

// How much of the cezve's coffee goes into the cup.
const CEZVE_POURED = 0.85;

function prep(g: DrinkGeo, t: number): Frame {
  const q = seg(t, C.prepMarks);
  const lean = q.i === 0 ? smooth(q.k) : q.i === 7 ? 1 - smooth(q.k) : 1;
  const f = bow(liftFoot(stepIn(g, t, C.closer * lean), lean), C.bow * lean);
  const rest = restPalms(f);
  const yawSand = g.s.place.yaw;
  const yawPour = g.s.place.yaw + Math.PI / 2;
  const sand = inSand(q);
  const inPot = pourHold(null, at(g, ...cezveLocal(sand)), 0, yawSand);
  const restPot = pourHold(null, at(g, ...cezveLocal({ slide: 0, stir: 0, sink: 0 })), 0, yawSand);
  const heatPot = pourHold(null, at(g, ...cezveLocal({ slide: 1, stir: 0, sink: Q.bury })), 0, yawSand);
  const raised = pourHold(null, [heatPot.at[0], heatPot.at[1] + C.lift, heatPot.at[2]], 0, yawSand);
  const cupTop = at(g, Q.cup[0], top + 0.01 + cup.h + C.pourUp, Q.cup[1]);
  const over = pourHold(cupTop, null, 0, yawPour);
  const set = at(g, Q.cup[0], top, Q.cup[1]);
  const left: Vec3 = [Math.cos(f.heading) * C.steady.side * 0.3 - Math.sin(f.heading) * C.steady.side, C.steady.up, -Math.sin(f.heading) * C.steady.side * 0.3 - Math.cos(f.heading) * C.steady.side];
  const steady: Vec3 = [set[0] + left[0], set[1] + left[1], set[2] + left[2]];
  lookTo(f, q.i <= 3 ? heatPot.at : cupTop, 0.6);
  if (q.i === 0) {
    reachTo(f, "R", mix3(rest.R, restPot.grip, q.k, 0.04), 1, { elbow: C.elbowR });
    return f;
  }
  if (q.i === 1 || q.i === 2) {
    reachTo(f, "R", inPot.grip, 1, { elbow: C.elbowR });
    return f;
  }
  if (q.i === 3) {
    const h = pourHold(null, mix3(heatPot.at, raised.at, q.k), 0, yawSand);
    reachTo(f, "R", h.grip, 1, { elbow: C.elbowR });
    f.held = [holdAt("cezve", f, h)];
    return f;
  }
  if (q.i === 4) {
    const quat = new THREE.Quaternion().slerpQuaternions(raised.quat, over.quat, smooth(q.k));
    const pos = mix3(raised.at, over.at, q.k, 0.04);
    const grip = new THREE.Vector3(...C.handle).applyQuaternion(quat).add(new THREE.Vector3(...pos));
    const h: Hold = { at: pos, quat, grip: [grip.x, grip.y, grip.z] };
    reachTo(f, "R", h.grip, 1, { elbow: C.elbowR });
    reachTo(f, "L", mix3(rest.L, steady, q.k, 0.04), 1, { elbow: DRINKING.elbowL });
    f.held = [holdAt("cezve", f, h)];
    return f;
  }
  if (q.i === 5) {
    const h = pourHold(cupTop, null, C.tilt * hump(q.k, 0, 1), yawPour);
    reachTo(f, "R", h.grip, 1, { elbow: C.elbowR });
    reachTo(f, "L", steady, 1, { elbow: DRINKING.elbowL });
    // The coffee leaves the pot as it pours into the cup (the pot's foam lowering with the cup's rising).
    f.held = [holdAt(terraceLevel("cezve", 1 - CEZVE_POURED * smooth(q.k)), f, h)];
    return f;
  }
  if (q.i === 6) {
    // Back to the sand, nearly empty.
    const quat = new THREE.Quaternion().slerpQuaternions(over.quat, restPot.quat, smooth(q.k));
    const pos = mix3(over.at, restPot.at, q.k, 0.06);
    const grip = new THREE.Vector3(...C.handle).applyQuaternion(quat).add(new THREE.Vector3(...pos));
    reachTo(f, "R", [grip.x, grip.y, grip.z], 1, { elbow: C.elbowR });
    reachTo(f, "L", steady, 1, { elbow: DRINKING.elbowL });
    if (q.k < 0.85) f.held = [holdAt(terraceLevel("cezve", 1 - CEZVE_POURED), f, { at: pos, quat, grip: [grip.x, grip.y, grip.z] })];
    return f;
  }
  const k = q.k;
  const palm = mix3(steady, carrySaucer(f), smooth(k), 0.04);
  const off = mix3([-left[0], -left[1], -left[2]], [0, DRINKING.saucerUp, 0], smooth(k));
  const saucer: Vec3 = [palm[0] + off[0], palm[1] + off[1], palm[2] + off[2]];
  const base: Vec3 = [saucer[0], saucer[1] + TERRACE_PROPS.saucer.h * 0.9, saucer[2]];
  const h = vesselHold(g.spec, base, f.heading);
  const out = carrying(g.spec, f, palm, 1, h);
  out.held[0] = { ...out.held[0], at: saucer };
  if (k < 0.5) reachTo(out, "R", mix3(restPot.grip, rest.R, k / 0.5, 0.04), 1, { elbow: DRINKING.restElbowR });
  else if (k < 1) reachTo(out, "R", mix3(rest.R, h.grip, (k - 0.5) / 0.5), 1, { elbow: DRINKING.elbowR });
  return out;
}

export const COFFEE_SPEC: DrinkSpec = {
  id: "turkish_coffee",
  vessel: "coffee_cup",
  levelKind: (l) => terraceLevel("coffee_cup", l),
  saucer: "coffee_saucer",
  prep: C.prepMarks[C.prepMarks.length - 1],
  walk: C.walk,
  via: C.via,
  grip: C.grip,
  near: C.near,
  lips: C.lips,
  setAt: Q.cup,
  setUp: 0.01,
  rot: -Math.PI / 2,
  prepFrame: prep,
};

// `foam` is the coffee in the cezve in the sand, of its fill line: ready (water and coffee in) when the stove waits,
// rising to the line as it brews, what the pour leaves once it is back.
export type CoffeeShown = { cezve: Vec3 | null; foam: number; cupFill: number; setDown: boolean };

export function coffeeShown(st: FxState): CoffeeShown {
  const home = cezveLocal({ slide: 0, stir: 0, sink: 0 });
  const idle: CoffeeShown = { cezve: home, foam: C.foam[0], cupFill: 0, setDown: true };
  if (st.move !== "turkish_coffee" || st.phase === "idle") return idle;
  const left = 1 - CEZVE_POURED;
  const p = drinkPhases(COFFEE_SPEC, st.phase, st.t, st.cut);
  if (p.stage === "prep") {
    const q = seg(st.t, C.prepMarks);
    const foam = q.i < 2 ? C.foam[0] : q.i === 2 ? C.foam[0] + (C.foam[1] - C.foam[0]) * smooth(q.k) : C.foam[1];
    // Lifted out of the sand, the pot in the hand fades in over FADE.span (util.ts fadeHeld): the pot in the sand stays
    // under it until it is whole, so the lift never shows a see-through pot.
    const lifting = q.i === 3 && st.t - C.prepMarks[3] < FADE.span;
    const pot = q.i <= 2 || lifting ? cezveLocal(inSand(q.i <= 2 ? q : { i: 3, k: 0 })) : q.i === 6 && q.k >= 0.85 ? home : q.i === 7 ? home : null;
    const cupFill = q.i < 5 ? 0 : q.i === 5 ? smooth((q.k - 0.2) / 0.6) : 1;
    return { cezve: pot, foam: pot === home && q.i >= 6 ? left : foam, cupFill, setDown: !(q.i === 7 && q.k > 0) };
  }
  const after = { ...idle, foam: left };
  if (p.stage === "put") return { ...after, setDown: p.k >= 0.6 };
  if (p.stage === "step") return after;
  return { ...after, setDown: false };
}

function coffeeFx(live: Live) {
  const pot = live.part("sand_stove.cezve");
  const set = live.part("sand_stove.mine");
  // The coffee in the cezve at each of its steps (fx/props/terrace.ts cezveBrew), the one at the shown level drawn.
  const brews = Array.from({ length: TERRACE_STEPS }, (_, i) => {
    const o = new THREE.Group();
    o.name = "fx.cezve.brew";
    cezveBrew(o, (i + 1) / TERRACE_STEPS, "fx.cezve.brew");
    o.visible = false;
    pot?.add(o);
    return o;
  });
  // The coffee rising in the waiting cup as it is poured: a foam disc inside the cup's wall at its height.
  const fill = new THREE.Mesh(G.cyl(1, 1, 0.003, 18), mat(TERRACE_TONES.foam, { rough: 0.6 }));
  fill.name = "fx.cup.fill";
  fill.position.y = 0.01 + cup.h - 0.006;
  set?.add(fill);
  const stream = pourStream(live, "fx.cezve.stream", C.stream);
  return (st: FxState) => {
    const v = coffeeShown(st);
    const spout = st.move === "turkish_coffee" ? heldSpout(st.actor, /^cezve(\.f\d+)?$/, C.lip) : null;
    stream.set(spout?.at ?? null, top + 0.01 + cup.h * C.inCup, spout ? flowOf(spout.tilt, C.flow[0], C.flow[1]) : 0);
    if (pot) {
      pot.visible = !!v.cezve;
      if (v.cezve) pot.position.set(v.cezve[0], v.cezve[1], v.cezve[2]);
    }
    const step = Math.round(v.foam * TERRACE_STEPS);
    brews.forEach((b, i) => (b.visible = i + 1 === step));
    if (set) set.visible = v.setDown;
    fill.visible = v.cupFill > 0.05;
    const y = cup.h * (0.35 + 0.53 * v.cupFill);
    const r = coffeeCupInner(y) - 0.0015;
    fill.position.y = 0.01 + y;
    fill.scale.set(r, 1, r);
  };
}

export const COFFEE_KITS: Kit[] = [
  {
    kind: "sand_stove",
    moves: [
      {
        id: "turkish_coffee",
        group: "idle_time",
        item: "sand_stove",
        held: "coffee_cup",
        enter: drinkEnter(COFFEE_SPEC),
        loop: DRINKING.loopMarks[DRINKING.loopMarks.length - 1],
        exit: drinkExit(COFFEE_SPEC),
        stops: ["sand_stove", "sand_stove.alt", "sand_stove"],
        facing: "free",
        allow: [
          { body: /^hand\.[LR]$/, part: /^(sand_stove\.(cezve|pot|handle|mine|saucer|cup|cupband|tray|sand|tin)|sand_stove\.top|fx\.(cezve|cup))/ },
          { body: /^(hips|thigh\.[LR]|spine)$/, part: /^tea_bench\.(cushion|pillow|border)$/ },
        ],
        frame: fadeHeld(drinkFrame(COFFEE_SPEC)),
      },
    ],
    fx: coffeeFx,
  },
];
