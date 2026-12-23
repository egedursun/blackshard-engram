import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { body, bump, clamp01, lerp3, ramp, spotOf, standing, vec } from "../kit";
import { spot } from "../../spots";
import type { Frame } from "../../frame";
import type { Ctx, FxState, Kit, Live, Spot } from "../types";
import { named, pivot, standMove, workPoint } from "./common";

export const BOARD_MOVES = {
  inward: 0.2,
  pinch: 0.04,
  cardW: 0.24,
  cardH: 0.18,
  face: 0.019,
  stack: { x: 0.36, y: 1.45, n: 3, dx: 0.03, dy: -0.035, dz: 0.0025 },
  view: { x: 0.68, y: 1.5 },
  viewSide: 0.32,
  viewTwist: -0.45,
  search: { loop: 3.7, lift: 1.75 },
  list: { loop: 3.7, scatter: { x: 0.07, y: 0.05, rot: 0.32 }, sweepY: 1.5, sweepZ: 0.1, from: -0.3, to: 0.55 },
  viewMove: { loop: 2.5, hold: { side: -0.1, up: 1.47, ahead: 0.3 }, tilt: -0.35 },
  cards: [
    [-0.72, 1.55, 1],
    [-0.42, 1.58, 1],
    [-0.12, 1.53, 1],
    [-0.7, 1.18, 1],
    [-0.4, 1.2, 1],
    [-0.1, 1.16, 1],
    [0.36, 1.45, 3],
    [0.68, 1.5, 1],
    [0.66, 1.14, 1],
  ] as [number, number, number][],
};

function stackCard(j: number): { x: number; y: number; z: number } {
  const S = BOARD_MOVES.stack;
  return { x: S.x + j * S.dx, y: S.y + j * S.dy, z: BOARD_MOVES.face + j * S.dz };
}

function hinge(j: number): Vec3 {
  const c = stackCard(j);
  return [c.x, c.y + BOARD_MOVES.cardH / 2, c.z + 0.004];
}

function edgeAt(j: number, angle: number): Vec3 {
  const h = hinge(j);
  return [h[0], h[1] - BOARD_MOVES.cardH * Math.cos(angle), h[2] + BOARD_MOVES.cardH * Math.sin(angle)];
}

function searchAngles(t: number): [number, number] {
  const L = BOARD_MOVES.search.lift;
  const top = L * (ramp(t, 0.45, 1.05) - ramp(t, 1.55, 1.95)) + L * (ramp(t, 2.3, 2.9) - ramp(t, 3.25, 3.65));
  const second = L * (ramp(t, 2.3, 2.9) - ramp(t, 3.25, 3.65));
  return [top, second];
}

function searchWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const [a2] = searchAngles(t);
  const grip = s.model(...(edgeAt(2, a2).map((v, i) => (i === 2 ? v + 0.03 + 0.02 * Math.sin(a2) : i === 1 ? v - 0.025 : v)) as Vec3));
  f.hands.R = { p: grip, w: 1, elbow: [-0.9, -0.7, -0.1], wrist: [0.6 + 0.6 * Math.sin(a2), 0, 0] };
  f.hands.L = { p: body(f, [0.19, 0.92, 0.08]), w: 1 };
  const peek = bump(t, 0.95, 1.7, 0.4) + bump(t, 2.8, 3.4, 0.3);
  f.body.joints.head = [f.body.joints.head[0], f.body.joints.head[1], f.body.joints.head[2] + 0.16 * peek];
  f.look = { p: s.model(BOARD_MOVES.stack.x + 0.03, 1.42, BOARD_MOVES.face), w: 0.9 };
  return f;
}

function scatter(i: number): [number, number, number] {
  const h = (n: number) => (((Math.sin(n * 12.9898) * 43758.5453) % 1) + 1) % 1;
  const S = BOARD_MOVES.list.scatter;
  return [(h(i + 1) - 0.5) * 2 * S.x, (h(i + 7) - 0.5) * 2 * S.y, (h(i + 13) - 0.5) * 2 * S.rot];
}

function alignAt(t: number, x: number): number {
  const sweep = 0.6 + 0.9 * clamp01((x + 0.75) / 1.5);
  return ramp(t, sweep - 0.15, sweep + 0.35) * (1 - ramp(t, 3.0, 3.65));
}

function listHand(s: Spot, f: Frame, t: number): { p: Vec3; w: number } {
  const L = BOARD_MOVES.list;
  const a = s.model(L.from, L.sweepY, L.sweepZ);
  const b = s.model(L.to, L.sweepY + 0.05, L.sweepZ);
  const rest = body(f, [-0.2, 0.92, 0.1]);
  const p = vec(t, [
    [0, rest],
    [0.6, a],
    [1.45, b],
    [1.95, rest],
    [L.loop, rest],
  ]);
  return { p, w: 1 };
}

function listWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const h = listHand(s, f, t);
  const flick = bump(t, 0.6, 1.45, 0.2);
  f.hands.R = { p: h.p, w: 1, elbow: [-1, -0.5, -0.1], wrist: [-0.4 * flick, 0, 0.5 * flick] };
  f.hands.L = { p: body(f, [0.19, 0.92, 0.08]), w: 1 };
  f.body.joints.chest = [f.body.joints.chest[0], f.body.joints.chest[1] - 0.12 * flick * Math.cos(((t - 0.6) / 0.85) * Math.PI), f.body.joints.chest[2]];
  f.look = { p: s.model(0.15, 1.36, BOARD_MOVES.face), w: 0.8 };
  return f;
}

function viewPlan(s: Spot, f: Frame, t: number): { center: Vec3; tilt: number } {
  const V = BOARD_MOVES.viewMove;
  const board = s.model(BOARD_MOVES.view.x, BOARD_MOVES.view.y, BOARD_MOVES.face);
  const off = s.model(BOARD_MOVES.view.x, BOARD_MOVES.view.y, BOARD_MOVES.face + 0.08);
  const face = body({ ...f, heading: f.heading + BOARD_MOVES.viewTwist }, [V.hold.side, V.hold.up, V.hold.ahead]);
  const center = vec(t, [
    [0, board],
    [0.45, board],
    [0.6, off],
    [0.95, face],
    [1.55, face],
    [1.85, off],
    [2.0, board],
    [V.loop, board],
  ]);
  const tilt = V.tilt * (ramp(t, 0.6, 0.95) - ramp(t, 1.55, 1.85));
  return { center, tilt };
}

function viewTwist(t: number): number {
  return BOARD_MOVES.viewTwist * bump(t, 0.45, 2.0, 0.9);
}

function viewWork(ctx: Ctx, f: Frame, t: number): Frame {
  const s = spotOf(ctx);
  const tw = viewTwist(t);
  f.body.joints.spine = [f.body.joints.spine[0], f.body.joints.spine[1] + tw * 0.45, f.body.joints.spine[2]];
  f.body.joints.chest = [f.body.joints.chest[0], f.body.joints.chest[1] + tw * 0.55, f.body.joints.chest[2]];
  const { center } = viewPlan(s, f, t);
  const on = ramp(t, 0.0, 0.4) - ramp(t, 2.05, 2.45);
  const side = (sign: number): Vec3 => {
    const hd = f.heading + tw;
    const r = { x: -Math.cos(hd), y: Math.sin(hd) };
    const f2 = { x: Math.sin(hd), y: Math.cos(hd) };
    return [center[0] + r.x * sign * (BOARD_MOVES.cardW / 2 + 0.005) - f2.x * BOARD_MOVES.pinch, center[1] - 0.02, center[2] + r.y * sign * (BOARD_MOVES.cardW / 2 + 0.005) - f2.y * BOARD_MOVES.pinch];
  };
  const restL = body(f, [0.19, 0.92, 0.08]);
  const restR = body(f, [-0.19, 0.92, 0.08]);
  f.hands.L = { p: lerp3(restL, side(-1), on), w: 1, elbow: [0.9, -0.7, -0.2], wrist: [0, 0, -0.9 * on] };
  f.hands.R = { p: lerp3(restR, side(1), on), w: 1, elbow: [-0.9, -0.7, -0.2], wrist: [0, 0, 0.9 * on] };
  f.look = { p: center, w: 0.95 };
  return f;
}

const image_search = standMove("image_search", "magnet_board", BOARD_MOVES.search.loop, BOARD_MOVES.inward, (ctx, f, t) => searchWork(ctx, f, t), {
  allow: [{ body: /^hand\.R$/, part: /^face\.(card|image|sun)$/ }],
});
const image_list = standMove("image_list", "magnet_board", BOARD_MOVES.list.loop, BOARD_MOVES.inward, (ctx, f, t) => listWork(ctx, f, t));
const image_view = standMove("image_view", "magnet_board", BOARD_MOVES.viewMove.loop, BOARD_MOVES.inward, (ctx, f, t) => viewWork(ctx, f, t), {
  allow: [{ body: /^hand\.[LR]$/, part: /^face\.(card|image|sun)$/ }],
}, BOARD_MOVES.viewSide);

type Card = { group: THREE.Group; x: number; y: number };

function boardFx(live: Live) {
  const s = spot(live.id);
  const faces = [...named(live.model, "face.card"), ...named(live.model, "face.image"), ...named(live.model, "face.sun")];
  const used = new Set<THREE.Object3D>();
  const take = (x: number, y: number, z: number) => {
    const spots: [string, number, number, number][] = [
      ["face.card", x, y, z + 0.001],
      ["face.image", x, y + 0.012, z + 0.0016],
      ["face.sun", x + 0.06, y + 0.04, z + 0.0028],
    ];
    const out = faces.filter((m) => !used.has(m) && spots.some(([n, px, py, pz]) => m.name === n && Math.abs(m.position.x - px) < 0.003 && Math.abs(m.position.y - py) < 0.003 && Math.abs(m.position.z - pz) < 0.0004));
    for (const m of out) used.add(m);
    return out;
  };
  const flaps = [2, 1].map((j) => {
    const c = stackCard(j);
    return pivot(live.model, hinge(j), take(c.x, c.y, c.z), `fx.flap${j}`);
  });
  const viewCard = pivot(live.model, [BOARD_MOVES.view.x, BOARD_MOVES.view.y, BOARD_MOVES.face], take(BOARD_MOVES.view.x, BOARD_MOVES.view.y, BOARD_MOVES.face), "fx.viewcard");
  const cards: Card[] = BOARD_MOVES.cards.map(([x, y, n], i) => {
    const members: THREE.Object3D[] = [];
    for (let j = 0; j < n; j++) {
      const c = { x: x + j * BOARD_MOVES.stack.dx, y: y + j * BOARD_MOVES.stack.dy, z: BOARD_MOVES.face + j * BOARD_MOVES.stack.dz };
      if (n > 1 && j > 0) members.push(flaps[2 - j]);
      else if (x === BOARD_MOVES.view.x && y === BOARD_MOVES.view.y) members.push(viewCard);
      else members.push(...take(c.x, c.y, c.z));
    }
    const g = pivot(live.model, [x, y, 0], members, `fx.card${i}`);
    return { group: g, x, y };
  });
  const inv = new THREE.Matrix4();
  return (st: FxState) => {
    flaps.forEach((f) => (f.rotation.x = 0));
    viewCard.position.set(0, 0, BOARD_MOVES.face);
    viewCard.rotation.set(0, 0, 0);
    cards.forEach((c) => {
      c.group.position.set(c.x, c.y, 0);
      c.group.rotation.z = 0;
    });
    const id = st.phase === "idle" ? null : st.move;
    if (id === "image_search" && st.phase === "loop") {
      const [a2, a1] = searchAngles(st.t);
      flaps[0].rotation.x = -a2;
      flaps[1].rotation.x = -a1;
    }
    if (id === "image_list") {
      const k = st.phase === "loop" ? -1 : st.phase === "enter" ? st.k : 1 - st.k;
      cards.forEach((c, i) => {
        const sc = scatter(i);
        const amount = k >= 0 ? k : 1 - alignAt(st.t, c.x);
        c.group.position.set(c.x + sc[0] * amount, c.y + sc[1] * amount, 0.002 * amount);
        c.group.rotation.z = sc[2] * amount;
      });
    }
    if (id === "image_view" && st.phase === "loop") {
      const w = workPoint(s, BOARD_MOVES.inward, BOARD_MOVES.viewSide);
      const f = standing(w.x, w.y, w.heading, 0);
      const { center, tilt } = viewPlan(s, f, st.t);
      live.model.updateWorldMatrix(true, false);
      inv.copy(live.model.matrixWorld).invert();
      const p = new THREE.Vector3(...center).applyMatrix4(inv);
      const home = cards.find((c) => c.x === BOARD_MOVES.view.x && c.y === BOARD_MOVES.view.y);
      if (home) p.sub(home.group.position);
      viewCard.position.copy(p);
      viewCard.rotation.x = tilt;
    }
  };
}

export const BOARD_KIT: Kit = { kind: "magnet_board", moves: [image_search, image_list, image_view], fx: boardFx };
