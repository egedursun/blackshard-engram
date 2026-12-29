import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { WINE_COUNTER, WINE_GLASS, WINE_H } from "../../../items/private/bedroom";
import { buildModel, decorPlacements, placed } from "../../../items/catalog";
import { fade, fxMat } from "../../../fx/glow";
import { blend, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold } from "../../face";
import { CORE_PROPS, wineFill } from "../../../fx/props/core";
import { FILL_STEPS, wineKind } from "../../../fx/props/beverages";
import { nudge } from "../../stance";
import { sitPhase, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Stopped } from "../types";
import { CORNER_WINES } from "../../../items/beverages";
import { drink as barDrink } from "../../../items/drinks";
import { forwardOf, rightOf } from "../../../layout";
import { flowOf, heldSpout, pourStream } from "../../../fx/pour";
import { buildProp } from "../../../fx/props";
import { fadeHeld, clamp01, hideInstance, lookTo, near, pt, reachTo, seg, smooth, stand, step, through } from "./util";
import * as Facet from "../../../items/facet";

export const WINE = {
  enter: 9.0,
  loop: 5.0,
  exit: 8.4,
  chairName: "sarap koltugu",
  seat: 0.46,
  seatFeet: 0.5,
  seatAhead: 0.1,
  rackAt: { x: -0.02, z: 0.56 },
  pourStep: 0.4,
  pourSide: 0.07,
  tilt: 1.9,
  pourGap: 0.05,
  flow: [1.4, 1.8] as [number, number],
  stream: "#5a1428",
  cork: { open: 0.3, grab: 0.14, lift: 0.2, carry: 0.27, up: 0.06, side: 0.1, toward: 0.03, arc: 0.05, hold: { side: 0.06, fwd: 0.26, y: 1.02 }, shut: [0.25, 0.4, 0.65] as [number, number, number] },
  frontGap: 0.41,
  enterMarks: [0, 0.09, 0.18, 0.27, 0.45, 0.55, 0.6, 0.64, 0.82, 1],
  loopMarks: [0, 1.4, 2.4, 4.3, 5.0],
  exitMarks: [0, 0.1, 0.2, 0.42, 0.5, 0.58, 0.72, 0.84, 1],
  cutMarks: [0, 0.3, 0.6, 1],
  twist: 0.35,
  lean: 0.2,
  gaze: 1.0,
  sip: [0.3, 0.75] as [number, number],
  drink: { sip: 0.12, low: 0.3 },
  elbow: [-1, -0.4, 0.2] as Vec3,
  grip: { tip: [0, CORE_PROPS.wineGlass.stem + CORE_PROPS.wineGlass.bowl, -CORE_PROPS.wineGlass.rim], axis: [0, 1, 0], up: [0, 0, -1], grip: [0, 0.055, 0] } as Grip,
  nose: { point: "mouth", axis: [0.05, 1, -0.1], up: [0.5, 0, -1], shift: [-0.01, 0.03, 0.025] } as Aim,
  lips: { point: "mouth", axis: [0.35, 0.7, -0.6], up: [0.5, 0, -1] } as Aim,
};

function bottleLocal(): Vec3 {
  const t = 0.025;
  const sw = 1.95;
  const rackW = sw * 0.64;
  const cellW = (rackW - t) / 6;
  const y0 = 0.08 + t;
  const cellH = (WINE_H - t - y0) / 8;
  const x = -sw / 2 + t / 2 + (WINE_GLASS.col + 0.5) * cellW;
  const y = y0 + WINE_GLASS.row * cellH + 0.045;
  return [x, y, 0.51 / 2 - 0.03 - 0.136];
}

function glassTop(): number {
  return CORE_PROPS.wineGlass.stem + CORE_PROPS.wineGlass.bowl;
}

function wineGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const alt = s.alt!;
  const b = bottleLocal();
  const grip = s.model(b[0], b[1] + 0.02, b[2] + 0.11);
  const pulled = s.model(b[0], b[1] + 0.05, b[2] + 0.36);
  const glass = s.model(WINE_GLASS.x, WINE_COUNTER + 0.03, WINE_GLASS.z);
  const bottleDown = s.model(WINE_GLASS.bottleX, WINE_COUNTER + 0.03, WINE_GLASS.bottleZ);
  const pour = s.model(WINE_GLASS.x + WINE.pourSide, 0, 0.255 + WINE.pourStep);
  const rackAt = s.model(WINE.rackAt.x, 0, WINE.rackAt.z);
  const heading = Math.PI;
  const chair = { x: alt.pose.x + Math.sin(heading) * WINE.seatAhead, y: alt.pose.y + Math.cos(heading) * WINE.seatAhead, heading, height: WINE.seat, feet: WINE.seatFeet };
  const front = pt(chair.x + Math.sin(chair.heading) * WINE.frontGap, chair.y + Math.cos(chair.heading) * WINE.frontGap);
  const r = rightOf(s.look);
  const mouth = CORE_PROPS.bottle.mouth;
  const side = mouth * Math.sin(WINE.tilt);
  const pourHand: Vec3 = [glass[0] + r.x * side, glass[1] + glassTop() + WINE.pourGap - mouth * Math.cos(WINE.tilt), glass[2] + r.y * side];
  const f = forwardOf(s.look);
  const corkRest: Vec3 = [glass[0] + r.x * WINE.cork.side - f.x * WINE.cork.toward, glass[1], glass[2] + r.y * WINE.cork.side - f.y * WINE.cork.toward];
  return { s, alt, grip, pulled, glass, pourHand, corkRest, bottleDown, rackAt: pt(rackAt[0], rackAt[2]), pour: pt(pour[0], pour[2]), chair, front, window: [0.0, 1.5, alt.pose.y] as Vec3 };
}

const bottle = (side: "L" | "R" | null, rot: Vec3 = [0, 0, 0], at?: Vec3, open = false): Held => ({ kind: open ? "bottle_open" : "bottle", hand: side, rot, opacity: 1, ...(at ? { at } : {}) });
const corkIn = (side: "L", top: Vec3): Held => ({ kind: "cork", hand: side, rot: [0, 0, 0], opacity: 1, at: [top[0], top[1] - CORE_PROPS.bottle.cork.h, top[2]] });
const corkOn = (at: Vec3): Held => ({ kind: "cork", hand: null, rot: [0, 0, 0], opacity: 1, at });

function corkTop(palm: Vec3): Vec3 {
  return [palm[0], palm[1] + CORE_PROPS.bottle.mouth + CORE_PROPS.bottle.cork.out, palm[2]];
}

function up(p: Vec3, dy: number): Vec3 {
  return [p[0], p[1] + dy, p[2]];
}
export function wineLevel(t: number, cycle: number): number {
  const q = seg(t, WINE.loopMarks);
  const done = cycle + (q.i > 2 || (q.i === 2 && q.k > WINE.sip[1]) ? 1 : 0);
  return Math.max(WINE.drink.low, 1 - WINE.drink.sip * done);
}

export function wineLeft(stopped: Stopped | null, cycle: number): number {
  return stopped?.phase === "loop" ? wineLevel(stopped.t, cycle) : 1;
}

const glassOf = (f: Frame, h: Hold, level = 1): Held => ({ kind: wineKind("wine_glass", level), hand: "R", opacity: 1, at: h.at, rot: bodyRot(h, f.heading) });
const glassIn = (f: Frame, hand: Vec3, level = 1): Held => glassOf(f, inHand(WINE.grip, hand, f.heading, [0, 0, 0]), level);
const handOf = (f: Frame): Vec3 => {
  const h = f.hands.R!;
  return [h.p[0], h.p[1] + (f.rootY ?? 0), h.p[2]];
};

function mix3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

function seatedWine(g: ReturnType<typeof wineGeo>, t: number): Frame {
  const f = sitPhase(stand(g.front, g.chair.heading, t), g.chair, 1, t);
  return f;
}

function sipping(g: ReturnType<typeof wineGeo>, t: number, cycle = 0): Frame {
  const f = seatedWine(g, t);
  const q = seg(t, WINE.loopMarks);
  const gaze = q.i === 2 ? smooth(Math.min(1, q.k * 3)) * (1 - smooth((q.k - 0.85) / 0.15)) : 0;
  nudge(f.body, "chest", 0, WINE.twist * gaze, 0);
  const swirl = q.i === 0 ? Math.sin(q.k * Math.PI * 6) : 0;
  const swirlZ = q.i === 0 ? Math.cos(q.k * Math.PI * 6) : 0;
  const down = near(f, 0.1, 0.4, 0.9);
  lookTo(f, [down[0] + (g.window[0] - down[0]) * gaze, down[1] + (1.4 - down[1]) * gaze, down[2] + (g.window[2] - down[2]) * gaze], 0.9);
  const held = (p: Vec3) => inHand(WINE.grip, p, f.heading, [0, 0, 0]);
  const mixH = (a: Hold, b: Hold, k: number) => mixHold(a, b, smooth(clamp01(k)));
  const rest = held(near(f, 0.16, 0.3, 0.86));
  const swirlP = held(near(f, 0.16 + 0.03 * swirl, 0.3 + 0.03 * swirlZ, 0.9));
  const low = held(near(f, 0.16, 0.3, 0.9));
  const nose = q.i === 1 || q.i === 2 ? toFace(f, WINE.grip, WINE.nose) : rest;
  const lips = q.i === 2 ? toFace(f, WINE.grip, WINE.lips) : rest;
  let h = rest;
  if (q.i === 0) h = mixH(rest, swirlP, Math.min(1, q.k * 4));
  else if (q.i === 1) h = mixH(swirlP, nose, q.k);
  else if (q.i === 2) h = q.k < WINE.sip[0] ? mixH(nose, lips, q.k / WINE.sip[0]) : q.k > WINE.sip[1] ? mixH(lips, low, (q.k - WINE.sip[1]) / (1 - WINE.sip[1])) : lips;
  else h = mixH(low, rest, q.k);
  reachTo(f, "R", h.grip, 1, { elbow: WINE.elbow });
  f.held = [glassOf(f, h, wineLevel(t, cycle))];
  return f;
}

function wineFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = wineGeo(ctx);
  if (phase === "loop") return sipping(g, t, info.cycle);
  const left = wineLeft(info.stopped, info.cycle);
  const rack = stand(g.rackAt, g.s.look, t);
  const home = stand(g.s.stand, g.s.look, t);
  const walkPour = stand(g.pour, g.s.look, t);
  const pour = stand(g.pour, g.s.look, t);
  nudge(pour.body, "spine", WINE.lean);
  nudge(pour.body, "chest", WINE.lean * 0.6);
  const altStand = stand(g.alt.stand, g.chair.heading, t);
  const front = stand(g.front, g.chair.heading, t);
  const el: Vec3 = [-1, -0.8, -0.2];
  if (phase === "enter") {
    const q = seg(t / WINE.enter, WINE.enterMarks);
    if (q.i === 0) {
      const f = step(home, rack, Math.min(1, q.k * 1.6));
      reachTo(f, "R", g.grip, smooth((q.k - 0.4) / 0.6), { elbow: el });
      return f;
    }
    if (q.i === 1) {
      reachTo(rack, "R", mix3(g.grip, g.pulled, q.k), 1, { elbow: el });
      rack.held = [bottle("R", [Math.PI / 2 * (1 - smooth(q.k)), 0, 0])];
      return rack;
    }
    if (q.i === 2) {
      const f = step(rack, q.k < 0.7 ? walkPour : blend(walkPour, pour, smooth((q.k - 0.7) / 0.3)), q.k);
      reachTo(f, "R", mix3(g.pulled, near(f, 0.16, 0.24, 1.08), Math.min(1, q.k * 2)), 1, { elbow: el });
      f.held = [bottle("R")];
      return f;
    }
    if (q.i === 3) {
      const C = WINE.cork;
      const carried = near(pour, 0.16, 0.24, 1.08);
      const upright = near(pour, C.hold.side, C.hold.fwd, C.hold.y);
      const steady: Vec3 = [g.glass[0] - 0.03, g.glass[1] + 0.06, g.glass[2] + 0.04];
      const rest = up(g.corkRest, CORE_PROPS.bottle.cork.h);
      const restUp = up(rest, C.up);
      lookTo(pour, g.glass, 0.8);
      if (q.k < C.open) {
        const top = corkTop(upright);
        const pulled = up(top, C.up);
        reachTo(pour, "R", mix3(carried, upright, Math.min(1, q.k / C.grab)), 1, { elbow: el });
        if (q.k < C.grab) {
          reachTo(pour, "L", top, smooth(q.k / C.grab), { elbow: [1, -0.8, -0.2] });
          pour.held = [bottle("R")];
        } else {
          const p = q.k < C.lift ? mix3(top, pulled, (q.k - C.grab) / (C.lift - C.grab)) : q.k < C.carry ? mix3(pulled, restUp, (q.k - C.lift) / (C.carry - C.lift), C.arc) : mix3(restUp, rest, (q.k - C.carry) / (C.open - C.carry));
          reachTo(pour, "L", p, 1, { elbow: [1, -0.8, -0.2] });
          pour.held = [bottle("R", [0, 0, 0], undefined, true), corkIn("L", p)];
        }
        return pour;
      }
      const k = (q.k - C.open) / (1 - C.open);
      const tilt = smooth(Math.min(1, k * 3)) * (1 - smooth((k - 0.85) / 0.15));
      reachTo(pour, "R", mix3(upright, g.pourHand, Math.min(1, k * 3)), 1, { elbow: el });
      reachTo(pour, "L", mix3(rest, steady, smooth(Math.min(1, k * 4)), C.arc), 1, { elbow: [1, -0.8, -0.2] });
      pour.held = [bottle("R", [0, 0, -WINE.tilt * tilt], undefined, true), corkOn(g.corkRest)];
      return pour;
    }
    if (q.i === 4) {
      const C = WINE.cork;
      const [reach, lift, shut] = C.shut;
      const steady: Vec3 = [g.glass[0] - 0.03, g.glass[1] + 0.06, g.glass[2] + 0.04];
      const down: Vec3 = [g.bottleDown[0], g.bottleDown[1] + 0.12, g.bottleDown[2]];
      const upright = near(pour, C.hold.side, C.hold.fwd, C.hold.y);
      const rest = up(g.corkRest, CORE_PROPS.bottle.cork.h);
      const restUp = up(rest, C.up);
      const palm = q.k < shut ? mix3(g.pourHand, upright, Math.min(1, q.k / reach)) : mix3(upright, down, (q.k - shut) / (1 - shut), 0.05);
      const pressed = corkTop(upright);
      const over = up(pressed, C.up);
      reachTo(pour, "R", palm, 1, { elbow: el });
      const open = q.k < shut;
      const L = { elbow: [1, -0.8, -0.2] as Vec3 };
      const lp = q.k < reach ? mix3(steady, rest, q.k / reach, C.arc) : q.k < lift ? mix3(rest, restUp, (q.k - reach) / (lift - reach)) : open ? (q.k < shut - 0.08 ? mix3(restUp, over, (q.k - lift) / (shut - 0.08 - lift), C.arc) : mix3(over, pressed, (q.k - shut + 0.08) / 0.08)) : pressed;
      reachTo(pour, "L", lp, open ? 1 : 1 - smooth((q.k - shut) / (1 - shut)), L);
      const cork = q.k < reach ? [corkOn(g.corkRest)] : open ? [corkIn("L", lp)] : [];
      pour.held = [bottle("R", [0, 0, 0], undefined, open), ...cork];
      return pour;
    }
    if (q.i === 5) {
      reachTo(pour, "R", mix3([g.bottleDown[0], g.bottleDown[1] + 0.12, g.bottleDown[2]], [g.glass[0], g.glass[1] + WINE.grip.grip[1], g.glass[2]], q.k, 0.08), 1, { elbow: el });
      return pour;
    }
    if (q.i === 6) {
      reachTo(pour, "R", mix3([g.glass[0], g.glass[1] + WINE.grip.grip[1], g.glass[2]], near(pour, 0.18, 0.3, 0.95), q.k, 0.04), 1, { elbow: el });
      pour.held = [glassIn(pour, handOf(pour))];
      return pour;
    }
    if (q.i === 7) {
      const f = through([q.k < 0.2 ? blend(pour, walkPour, smooth(q.k / 0.2)) : walkPour, altStand, front], q.k);
      reachTo(f, "R", near(f, 0.18, 0.3, 0.95), 1, { elbow: el });
      f.held = [glassIn(f, handOf(f))];
      return f;
    }
    const f = sitPhase(front, g.chair, Math.max(q.k, 0.35), t);
    reachTo(f, "R", near(f, 0.18, 0.3, 0.95), 1, { elbow: el });
    const hold = blend(f, sipping(g, 0), smooth(q.k));
    hold.held = [glassIn(hold, handOf(hold))];
    return hold;
  }
  if (info.cut) {
    const st = info.stopped;
    const seatedNow = !st || st.phase === "loop" || (st.phase === "enter" && st.t / WINE.enter > WINE.enterMarks[8] + 0.3 * (1 - WINE.enterMarks[8]));
    if (!seatedNow) return blend(info.from ?? rack, stand(pt(info.from?.x ?? rack.x, info.from?.y ?? rack.y), info.from?.heading ?? rack.heading, t), smooth(t / WINE.exit));
    const q = seg(t / WINE.exit, WINE.cutMarks);
    const lowered = (f: Frame, w: number) => reachTo(f, "R", near(f, 0.16, 0.3, 0.9), w, { elbow: WINE.elbow });
    if (q.i === 0) return blend(info.from ?? sipping(g, 0), lowered(sitPhase(front, g.chair, 1, t), 1), smooth(q.k));
    if (q.i === 1) return lowered(sitPhase(front, g.chair, 1 - q.k * 0.65, t), 1 - smooth(q.k));
    return step(front, altStand, q.k);
  }
  const q = seg(t / WINE.exit, WINE.exitMarks);
  if (q.i === 0) {
    const f = blend(info.from ?? sipping(g, 0), sitPhase(front, g.chair, 1, t), smooth(q.k));
    reachTo(f, "R", near(f, 0.18, 0.3, 0.86), 1, { elbow: el });
    f.held = [glassIn(f, handOf(f), left)];
    return f;
  }
  if (q.i === 1) {
    const f = sitPhase(front, g.chair, 1 - q.k * 0.65, t);
    reachTo(f, "R", near(f, 0.18, 0.3, 0.95), 1, { elbow: el });
    f.held = [glassIn(f, handOf(f), left)];
    return f;
  }
  if (q.i === 2) {
    const f = through([front, altStand, walkPour], q.k);
    if (q.k > 0.8) f.body = blend(f, pour, smooth((q.k - 0.8) / 0.2)).body;
    reachTo(f, "R", near(f, 0.18, 0.3, 0.95), 1, { elbow: el });
    f.held = [glassIn(f, handOf(f), left)];
    return f;
  }
  if (q.i === 3) {
    reachTo(pour, "R", mix3(near(pour, 0.18, 0.3, 0.95), [g.glass[0], g.glass[1] + WINE.grip.grip[1], g.glass[2]], q.k, 0.04), 1, { elbow: el });
    pour.held = [glassIn(pour, handOf(pour), left)];
    return pour;
  }
  if (q.i === 4) {
    reachTo(pour, "R", mix3([g.glass[0], g.glass[1] + WINE.grip.grip[1], g.glass[2]], [g.bottleDown[0], g.bottleDown[1] + 0.12, g.bottleDown[2]], q.k, 0.08), 1, { elbow: el });
    return pour;
  }
  if (q.i === 5) {
    const f = step(q.k < 0.3 ? blend(pour, walkPour, smooth(q.k / 0.3)) : walkPour, rack, q.k);
    const carry = near(f, 0.16, 0.24, 1.08);
    reachTo(f, "R", q.k < 0.5 ? mix3([g.bottleDown[0], g.bottleDown[1] + 0.12, g.bottleDown[2]], carry, q.k * 2, 0.05) : mix3(carry, g.pulled, (q.k - 0.5) * 2), 1, { elbow: el });
    f.held = [bottle("R")];
    return f;
  }
  if (q.i === 6) {
    reachTo(rack, "R", mix3(g.pulled, g.grip, q.k), 1, { elbow: el });
    rack.held = [bottle("R", [(Math.PI / 2) * smooth(q.k), 0, 0])];
    return rack;
  }
  const f = step(rack, home, smooth((q.k - 0.3) / 0.7));
  reachTo(f, "R", g.grip, 1 - smooth(Math.min(1, q.k * 2)), { elbow: el });
  return f;
}

export function isWine(move: string | null): boolean {
  return move === "wine" || (!!move && move.startsWith("wine.") && CORNER_WINES.includes(move.slice(5)));
}

export function wineColour(move: string | null): string | null {
  return move?.startsWith("wine.") ? (barDrink(move.slice(5))?.colour ?? null) : null;
}

type Shown = { bottleIn: boolean; bottleDown: boolean; glassDown: boolean; fill: number };

export function wineShown(st: FxState): Shown {
  const idle: Shown = { bottleIn: true, bottleDown: false, glassDown: true, fill: 0 };
  if (!isWine(st.move) || st.phase === "idle") return idle;
  if (st.phase === "loop") return { bottleIn: false, bottleDown: true, glassDown: false, fill: wineLevel(st.t, st.cycle) };
  if (st.phase === "enter") {
    const q = seg(st.t / WINE.enter, WINE.enterMarks);
    const fill = q.i < 3 ? 0 : q.i === 3 ? smooth((q.k - 0.25) / 0.6) : 1;
    return { bottleIn: q.i < 1, bottleDown: q.i >= 5, glassDown: q.i < 6, fill };
  }
  if (st.cut) return idle;
  const q = seg(st.t / WINE.exit, WINE.exitMarks);
  return { bottleIn: q.i >= 7, bottleDown: q.i < 5, glassDown: q.i >= 4, fill: wineLeft(st.stopped, st.cycle) };
}

function wineBuild(place: Parameters<NonNullable<Kit["build"]>>[0]) {
  const inner = buildModel(place);
  const decor = decorPlacements().filter((d) => d.kind === WINE.chairName || d.kind === "sarap masasi").filter((d) => Math.hypot(d.x - place.x, d.z - place.z) < 3);
  const extras = decor.map((d) => placed(d));
  return { model: inner, extras, owners: decor.map((d) => d.id) };
}

function wineFx(live: Live) {
  const target = bottleLocal();
  const meshes: { mesh: THREE.InstancedMesh; index: number }[] = [];
  live.model.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (!m.isInstancedMesh || !(m.name === "wine.bottle" || m.name === "wine.neck")) return;
    const p = new THREE.Vector3();
    const mi = new THREE.Matrix4();
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, mi);
      p.setFromMatrixPosition(mi);
      const dz = m.name === "wine.neck" ? 0.18 : 0;
      if (Math.abs(p.x - target[0]) < 0.02 && Math.abs(p.y - target[1]) < 0.02 && Math.abs(p.z + dz - target[2]) < 0.02) meshes.push({ mesh: m, index: i });
    }
  });
  const glass = live.part("wine.myglass");
  const down = new THREE.Group();
  down.name = "fx.wine.bottle";
  const corked = buildProp("bottle");
  corked.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.name = "fx.wine.bottle";
  });
  down.add(corked);
  down.position.set(WINE_GLASS.bottleX, WINE_COUNTER + 0.03, WINE_GLASS.bottleZ);
  live.overlay.add(down);
  const tone = fxMat("#7a1f35", 0.15, 0.85);
  const bowl = WINE_COUNTER + 0.03 + CORE_PROPS.wineGlass.stem;
  const levels = Array.from({ length: FILL_STEPS }, (_, i) => {
    const m = new THREE.Mesh(Facet.lathe(wineFill((i + 1) / FILL_STEPS).map(([x, y]) => new THREE.Vector2(x, y)), 20), tone);
    m.name = "fx.wine.fill";
    m.position.set(WINE_GLASS.x, bowl, WINE_GLASS.z);
    m.visible = false;
    live.overlay.add(m);
    return m;
  });
  const tint = tone.color.clone();
  const stores = new Map<THREE.InstancedMesh, Map<number, THREE.Matrix4>>();
  const stream = pourStream(live, "fx.wine.stream", WINE.stream);
  return (st: FxState) => {
    const v = wineShown(st);
    const spout = isWine(st.move) ? heldSpout(st.actor, "bottle_open", [0, CORE_PROPS.bottle.mouth, 0]) : null;
    ((stream.mesh.material as THREE.MeshStandardMaterial).color as THREE.Color).set(wineColour(st.move) ?? WINE.stream);
    const surface = v.fill > 0.02 ? bowl + wineFill(v.fill)[wineFill(v.fill).length - 1][1] : bowl + CORE_PROPS.wineGlass.floor;
    stream.set(spout?.at ?? null, surface, spout ? flowOf(spout.tilt, WINE.flow[0], WINE.flow[1]) : 0);
    for (const { mesh, index } of meshes) {
      let m = stores.get(mesh);
      if (!m) {
        m = new Map();
        stores.set(mesh, m);
      }
      hideInstance(mesh, index, !v.bottleIn, m);
    }
    down.visible = v.bottleDown;
    if (glass) glass.visible = v.glassDown;
    tone.color.set(wineColour(st.move) ?? tint);
    const shown = v.glassDown && v.fill > 0.02 ? Math.max(1, Math.round(v.fill * FILL_STEPS)) - 1 : -1;
    levels.forEach((m, i) => {
      m.visible = i === shown;
      if (m.visible) fade(m, 0.85);
    });
  };
}

function wineOf(base: MoveDef, id: string): MoveDef {
  const kind = `wine_glass.${id}`;
  return {
    ...base,
    id: `wine.${id}`,
    held: kind,
    frame: (ctx, phase, t, info) => {
      const f = base.frame(ctx, phase, t, info);
      f.held = f.held.map((h) => (/^wine_glass(\.f\d+)?$/.test(h.kind) ? { ...h, kind: h.kind.replace(/^wine_glass/, kind) } : h));
      return f;
    },
  };
}

const WINE_MOVE: MoveDef = {
  id: "wine",
  group: "idle_time",
  item: "wine_corner",
  held: "wine_glass",
  enter: WINE.enter,
  loop: WINE.loop,
  exit: WINE.exit,
  stops: ["wine_corner", "wine_corner.alt"],
  facing: "free",
  exitBlend: 0.1,
  allow: [
    { body: /^hand\.[LR]$/, part: /^(wine\.(bottle|neck|myglass|counter|shelf|divider)|fx\.wine\.bottle)$/ },
    { body: /^(hips|thigh\.[LR])$/, part: /^wine_chair\.(cushion|base)$/ },
  ],
  frame: fadeHeld(wineFrame),
};

export const WINE_KITS: Kit[] = [
  {
    kind: "wine_corner",
    moves: [WINE_MOVE, ...CORNER_WINES.map((id) => wineOf(WINE_MOVE, id))],
    fx: wineFx,
    build: wineBuild,
  },
];
