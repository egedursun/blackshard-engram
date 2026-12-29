import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { extrasOf } from "../../../items/catalog";
import { GO_TABLE, goGrid, goPoint, goStoneGeometry, goStoneRadius, goSurface } from "../../../items/go";
import { FLUSH, M } from "../../../items/kit";
import { forwardOf, type Point } from "../../../layout";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { hunch } from "../../stance";
import { body, bump, lerp3, spotOf } from "../kit";
import { spot } from "../../spots";
import { CHESS, beckon, reachMove, seatOfSide, seatedAt, type Side } from "../corridor/chess";
import { origin, plantStep, posed, reachTo, sitDown, travel } from "../corridor/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot, Staged, Stopped } from "../types";
import { GO_ENTER, GO_EXIT, GO_GAME_ENTER, GO_GAME_LOOP, GO_LOOP, GO_PLAY, placing, seedOf, sizeOf, stonesAt, goSequence, windowAt, type GoSide } from "./go-plan";

export const GO_MOVES = { solo: "go", duel: "go.duel", robot: "go.robot", game: "go_game" } as const;

const GO = {
  grip: 0.032,
  far: 0.06,
  look: 0.45,
  base: 0.6,
  tap: 5,
  lean: 0.6,
};

export const GO_STONE_PROPS = { b: "go_black", w: "go_white" } as const;

function sideFor(s: Spot, who: GoSide): Side {
  const C = CHESS;
  const alt = who === "robot" && s.alt;
  const pose = alt ? s.alt!.pose : s.pose;
  const heading = alt ? s.alt!.look : s.look;
  const st = alt ? s.alt!.stand : s.stand;
  const f = forwardOf(heading);
  const seat = origin(pose.x - f.x * C.back, pose.y - f.y * C.back, heading);
  const front = origin(seat.x + f.x * C.front, seat.y + f.y * C.front, heading);
  const ex = extrasOf(s.place)[alt ? 1 : 0];
  return {
    stand: origin(st.x, st.y, heading),
    seat,
    front,
    stoolSeat: { x: seat.x - f.x * C.hips, y: seat.y - f.y * C.hips },
    stoolAside: { x: ex.x, y: ex.z },
  };
}

export function goPointAt(s: Spot, p: number, size: number, up = 0): Vec3 {
  const [x, z] = goPoint(p, size);
  return s.model(x, goSurface() + up, z);
}

export function bowlAt(s: Spot, who: GoSide, up = 0): Vec3 {
  const B = GO_TABLE.bowl;
  const sign = who === "engram" ? 1 : -1;
  return s.model(sign * B.x, GO_TABLE.top + B.h + B.lid + up, sign * B.z);
}

function center(s: Spot): Vec3 {
  return s.model(0, goSurface(), 0);
}

function watch(s: Spot, sd: Side, u: number, t: number): Frame {
  const f = seatedAt(sd, t);
  const a = s.model(-0.12, goSurface(), 0.08);
  const b = s.model(0.12, goSurface(), -0.08);
  f.look = { p: lerp3(a, b, 0.5 + 0.5 * Math.sin((u / GO_LOOP) * Math.PI * 4)), w: GO.look };
  f.face = GO.base;
  return f;
}

function ponder(s: Spot, sd: Side, u: number, t: number): Frame {
  const f = seatedAt(sd, t);
  f.look = { p: center(s), w: GO.look };
  f.face = GO.base;
  const k = bump(u, 0, GO_PLAY.think, 0.9);
  const tap = Math.sin(t * GO.tap) * 0.01;
  return reachTo(f, "R", body(f, [-0.03, 1.2 + tap, 0.17]), k, { elbow: [-0.4, -1, 0.3], wrist: [0.6, 0, 0.3] });
}

function place(s: Spot, sd: Side, who: GoSide, p: number, size: number, shade: "b" | "w", k: number, t: number): Frame {
  const from = bowlAt(s, who, GO.grip);
  const to = goPointAt(s, p, size, GO.grip);
  const near = s.model(0, 0, who === "engram" ? 1 : -1);
  const c = center(s);
  const far = Math.hypot(to[0] - c[0], to[2] - c[2]) > GO.far && (to[0] - c[0]) * (near[0] - c[0]) + (to[2] - c[2]) * (near[2] - c[2]) < 0;
  const f = reachMove(seatedAt(sd, t), from, to, far, GO_STONE_PROPS[shade], k);
  const c2 = center(s);
  const depth = Math.max(0, ((to[0] - c2[0]) * (c2[0] - near[0]) + (to[2] - c2[2]) * (c2[2] - near[2])) / Math.hypot(c2[0] - near[0], c2[2] - near[2]));
  const reach = bump(k, 0, 1, 0.2) * Math.min(1, depth / (GO_TABLE.grid.d / 2));
  if (reach > 0) f.body = hunch(f.body, GO.lean * reach);
  return f;
}

function enterAt(sd: Side, u: number, t: number, s: Spot): Frame {
  const P = GO_PLAY;
  if (u < P.enterStep) return travel(sd.stand, sd.front, u / P.enterStep, t, [], P.enterStep);
  u -= P.enterStep;
  if (u < P.beckon) return beckon(posed(sd.front, t), sd, bump(u, 0, P.beckon, 0.4), t);
  u -= P.beckon;
  if (u < P.sit) return sitDown(posed(sd.front, t), seatOfSide(sd), CHESS.front, u / P.sit, t);
  return ponder(s, sd, u - P.sit, t);
}

function settle(f: Frame, from: Frame | null, k: number): Frame {
  const a = from?.hands.R;
  if (!a || a.w <= 0) return f;
  const e = smooth(Math.min(1, Math.max(0, k)));
  const rest = body(f, [-0.03, 1.2, 0.17]);
  const q = smooth(Math.min(1, Math.max(0, k * 2)));
  const p: Vec3 = [a.p[0] + (rest[0] - a.p[0]) * q, a.p[1] + (rest[1] - a.p[1]) * q, a.p[2] + (rest[2] - a.p[2]) * q];
  f.hands.R = { ...a, p, w: a.w * (1 - e) };
  return f;
}

export function seatedAtStop(st: Stopped | null, enter: number): boolean {
  if (!st) return true;
  if (st.phase === "exit") return st.t < GO_PLAY.rise * 0.5;
  if (st.phase === "enter") return st.t >= enter - GO_PLAY.sit * 0.5 - (enter - GO_ENTER);
  return true;
}

function exitAt(sd: Side, t: number, info: Info, enter: number): Frame {
  const P = GO_PLAY;
  if (info.cut && !seatedAtStop(info.stopped, enter)) {
    const from = info.from;
    const here = from ? posed(origin(from.x, from.y, from.heading), t) : posed(sd.stand, t);
    const k = Math.min(1, t / GO_EXIT);
    return settle(plantStep(here, posed(sd.stand, t), k), from, k);
  }
  if (info.cut) {
    const k = Math.min(1, t / GO_EXIT);
    if (k < CHESS.cutRise) return settle(sitDown(posed(sd.front, t), seatOfSide(sd), CHESS.front, 1 - k / CHESS.cutRise, t), info.from, k / CHESS.cutRise);
    return plantStep(posed(sd.front, t), posed(sd.stand, t), (k - CHESS.cutRise) / (1 - CHESS.cutRise));
  }
  let u = t;
  if (u < P.rise) return settle(sitDown(posed(sd.front, t), seatOfSide(sd), CHESS.front, 1 - u / P.rise, t), info.from, u / P.rise);
  u -= P.rise;
  if (u < P.aside) return beckon(posed(sd.front, t), sd, bump(u, 0, P.aside, 0.4), t);
  u -= P.aside;
  return plantStep(posed(sd.front, t), posed(sd.stand, t), Math.min(1, u / P.back));
}

function boardSize(ctx: Ctx): number {
  return sizeOf(ctx.board?.view.cells.length ?? 361);
}

function hobbyLoop(ctx: Ctx, who: GoSide, solo: boolean, t: number, cycle: number): Frame {
  const s = spotOf(ctx);
  const sd = sideFor(s, who);
  const size = boardSize(ctx);
  const seq = goSequence(size, seedOf(ctx.started));
  const win = windowAt(size, cycle, t);
  const mine = solo || (who === "engram" ? win?.index === 0 : win?.index === 1);
  if (win && mine) {
    const n = stonesAt(size, cycle, GO_PLAY.windows[win.index], 1);
    if (n < seq.length) return place(s, sd, who, seq[n], size, n % 2 === 0 ? "b" : "w", win.k, t);
  }
  const before = GO_PLAY.windows.map((w) => w - GO_PLAY.think);
  const thinking = before.findIndex((w, i) => (solo || (who === "engram" ? i === 0 : i === 1)) && t >= w && t < w + GO_PLAY.think);
  if (thinking >= 0) return ponder(s, sd, t - before[thinking], t);
  return watch(s, sd, t, t);
}

function hobbyMove(id: string, who: GoSide, solo: boolean): MoveDef {
  return {
    id,
    group: who === "robot" ? "robot" : "idle_time",
    item: "go_table",
    held: GO_STONE_PROPS.b,
    enter: GO_ENTER,
    loop: GO_LOOP,
    exit: GO_EXIT,
    facing: "item",
    exitBlend: 0.3,
    allow: ALLOW,
    startAt: who === "robot" ? (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }) : undefined,
    frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
      const s = spotOf(ctx);
      const sd = sideFor(s, who);
      if (phase === "enter") return enterAt(sd, t, t, s);
      if (phase === "exit") return exitAt(sd, t, info, GO_ENTER);
      return hobbyLoop(ctx, who, solo, t, info.cycle);
    },
  };
}

export type GoGesture = { k: number; to: number; size: number; shade: "b" | "w" };

export function goGesture(board: Staged | null | undefined, started: number | undefined, phase: Phase | "idle", t: number, cycle: number): GoGesture | null {
  const moved = board?.view.moved;
  if (!board || board.at === null || started === undefined || !moved) return null;
  const u = phase === "enter" ? t : phase === "loop" ? GO_GAME_ENTER + cycle * GO_GAME_LOOP + t : null;
  if (u === null) return null;
  const k = (u - (board.at - started)) / GO_PLAY.move;
  if (k < 0 || k >= 1) return null;
  return { k, to: moved.to, size: sizeOf(board.view.cells.length), shade: board.view.color === "white" ? "w" : "b" };
}

export function goTimes(move: string, cycle: number, board: Staged | null, started: number | undefined): number[] {
  const drop = CHESS.drop[0] * GO_PLAY.move;
  if (move === GO_MOVES.game) {
    if (!board?.view.moved || board.at === null || started === undefined) return [];
    const t = board.at - started + drop - (GO_GAME_ENTER + cycle * GO_GAME_LOOP);
    return t >= 0 && t < GO_GAME_LOOP ? [t] : [];
  }
  if (move !== GO_MOVES.solo && move !== GO_MOVES.duel) return [];
  const size = sizeOf(board?.view.cells.length ?? 361);
  const seq = goSequence(size, seedOf(started));
  if (!placing(size, cycle)) return [];
  return GO_PLAY.windows.filter((w) => stonesAt(size, cycle, w, 1) < seq.length).map((w) => w + drop);
}

function gameFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const sd = sideFor(s, "engram");
  if (phase === "exit") return exitAt(sd, t, info, GO_GAME_ENTER);
  const base = phase === "enter" ? enterAt(sd, t, t, s) : watch(s, sd, t, t);
  if (phase === "enter") return base;
  const g = goGesture(ctx.board, ctx.started, phase, t, info.cycle);
  if (!g) return base;
  const f = place(s, sd, "engram", g.to, g.size, g.shade, g.k, t);
  const reach = bump(g.k, 0, 1, 0.55);
  if (base.look) f.look = { p: lerp3(base.look.p, f.look?.p ?? base.look.p, reach), w: base.look.w + ((f.look?.w ?? base.look.w) - base.look.w) * reach };
  return f;
}

const ALLOW = [
  { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
  { body: /^hand\.R$/, part: /^go\.(stone|bowl|bowl\.lid|bowl\.knob|surface|slab|grid\.line|grid\.hoshi|fx\.stone)$/ },
];

export const goGame: MoveDef = {
  id: GO_MOVES.game,
  group: "idle_time",
  item: "go_table",
  held: GO_STONE_PROPS.b,
  enter: GO_GAME_ENTER,
  loop: GO_GAME_LOOP,
  exit: GO_EXIT,
  stops: ["go_table"],
  facing: "item",
  exitBlend: 0.3,
  allow: ALLOW,
  frame: gameFrame,
};

function stoolAt(s: Spot, who: GoSide, st: Pick<FxState, "phase" | "t" | "cut" | "stopped">, enter: number, seated: boolean): Point {
  const sd = sideFor(s, who);
  if (!seated) return sd.stoolAside;
  const P = GO_PLAY;
  const lerp = (p: Point, q: Point, k: number): Point => {
    const e = smooth(Math.min(1, Math.max(0, k)));
    const back = forwardOf(sd.seat.heading);
    const bow = Math.sin(Math.PI * e) * CHESS.bow;
    return { x: p.x + (q.x - p.x) * e - back.x * bow, y: p.y + (q.y - p.y) * e - back.y * bow };
  };
  const inAt = (t: number) => lerp(sd.stoolAside, sd.stoolSeat, (t - P.enterStep) / P.beckon);
  if (st.phase === "enter") return inAt(st.t);
  if (st.phase === "loop") return sd.stoolSeat;
  if (st.phase !== "exit") return sd.stoolAside;
  const stop = st.stopped;
  const from = stop && stop.phase === "enter" ? inAt(stop.t) : sd.stoolSeat;
  if (st.cut && !seatedAtStop(stop, enter)) return sd.stoolAside;
  if (st.cut) return lerp(from, sd.stoolAside, (st.t / GO_EXIT - CHESS.cutAside) / (CHESS.cutRise - CHESS.cutAside));
  return lerp(from, sd.stoolAside, (st.t - P.rise) / P.aside);
}

type Pool = { meshes: THREE.InstancedMesh; shown: number };

function stonePool(root: THREE.Object3D, size: number, shade: "b" | "w"): Pool {
  const cap = size * size;
  const meshes = new THREE.InstancedMesh(goStoneGeometry(goStoneRadius(size)), shade === "b" ? M.ink() : M.white(), cap);
  meshes.name = "go.fx.stone";
  meshes.count = 0;
  meshes.castShadow = true;
  meshes.frustumCulled = false;
  root.add(meshes);
  return { meshes, shown: -1 };
}

export function goFx(live: Live) {
  const s = spot(live.id);
  const root = new THREE.Group();
  root.name = "go.fx";
  live.root.add(root);
  const origin3 = s.model(0, 0, 0);
  const axis = s.model(1, 0, 0);
  root.position.set(origin3[0], origin3[1], origin3[2]);
  root.rotation.y = Math.atan2(-(axis[2] - origin3[2]), axis[0] - origin3[0]);
  const idle = live.parts("go.stone");
  const shownGrid = live.parts("go.grid");
  const grids = new Map<number, THREE.Group>();
  const pools = new Map<string, Pool>();
  const gridOf = (size: number) => {
    let g = grids.get(size);
    if (!g) {
      g = goGrid(size, "go.fx.grid");
      g.position.y += FLUSH * 4;
      root.add(g);
      grids.set(size, g);
    }
    return g;
  };
  const poolOf = (size: number, shade: "b" | "w") => {
    const key = `${size}${shade}`;
    let p = pools.get(key);
    if (!p) {
      p = stonePool(root, size, shade);
      pools.set(key, p);
    }
    return p;
  };
  const m = new THREE.Matrix4();
  const lay = (p: Pool, points: number[], size: number) => {
    const tag = points.reduce((a, pt, i) => (a * 31 + pt * 7 + i) % 2147483647, size * 1009 + points.length);
    if (p.shown === tag) return;
    p.meshes.count = points.length;
    points.forEach((pt, i) => {
      const [x, z] = goPoint(pt, size);
      p.meshes.setMatrixAt(i, m.makeTranslation(x, goSurface() + FLUSH * 6, z));
    });
    p.meshes.instanceMatrix.needsUpdate = true;
    p.shown = tag;
  };
  const stools = live.extras;
  return (st: FxState) => {
    const move = st.phase === "idle" ? null : st.move;
    const hobby = move === GO_MOVES.solo || move === GO_MOVES.duel || move === GO_MOVES.robot;
    const game = move === GO_MOVES.game;
    const active = hobby || game;
    const both = move === GO_MOVES.duel || move === GO_MOVES.robot;
    const enter = game ? GO_GAME_ENTER : GO_ENTER;
    stools.forEach((h, k) => {
      const p = stoolAt(s, k === 0 ? "engram" : "robot", st, enter, k === 0 ? active : both);
      h.position.set(p.x, 0, p.y);
    });
    for (const o of idle) o.visible = !active;
    const size = active ? sizeOf(st.board?.view.cells.length ?? 361) : GO_TABLE.shown;
    for (const o of shownGrid) o.visible = !active || size === GO_TABLE.shown;
    for (const [n, g] of grids) g.visible = active && n === size;
    if (active && size !== GO_TABLE.shown) gridOf(size).visible = true;
    const black: number[] = [];
    const white: number[] = [];
    if (game && st.board) {
      const v = st.board.view;
      const g = goGesture(st.board, st.started, st.phase, st.t, st.cycle);
      const hide = g ? g.k < CHESS.drop[0] : false;
      v.cells.forEach((c, p) => {
        if (!c || (hide && v.moved && p === v.moved.to)) return;
        (c === "b" ? black : white).push(p);
      });
    } else if (hobby) {
      const seq = goSequence(size, seedOf(st.started));
      const stop = st.phase === "exit" ? st.stopped : null;
      const drop = CHESS.drop[0];
      const n = st.phase === "loop" ? stonesAt(size, st.cycle, st.t, drop) : stop?.phase === "loop" ? stonesAt(size, st.cycle, stop.t, drop) : st.phase === "exit" && !stop ? stonesAt(size, st.cycle, GO_LOOP, 0) : 0;
      seq.slice(0, Math.min(n, seq.length)).forEach((p, i) => (i % 2 === 0 ? black : white).push(p));
    }
    for (const [, p] of pools) p.meshes.visible = false;
    if (!active) return;
    for (const sh of ["b", "w"] as const) {
      const p = poolOf(size, sh);
      p.meshes.visible = true;
      lay(p, sh === "b" ? black : white, size);
    }
  };
}

export const GO_KITS: Kit[] = [
  {
    kind: "go_table",
    moves: [hobbyMove(GO_MOVES.solo, "engram", true), hobbyMove(GO_MOVES.duel, "engram", false), hobbyMove(GO_MOVES.robot, "robot", false), goGame],
    fx: goFx,
  },
];
