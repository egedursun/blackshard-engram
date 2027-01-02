import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { extrasOf } from "../../../items/catalog";
import { GO_LID_MAX, GO_STONE_MATS, GO_TABLE, bowlSpot, goGrid, goPoint, goShadowGeometry, goShadowMatrix, goStoneBase, goStoneGeometry, goStoneMatrix, goStoneRadius, goSurface, lidSpots } from "../../../items/go";
import { forwardOf, type Point } from "../../../layout";
import { restHands, toRoot, type Frame, type Hand } from "../../frame";
import { ARM_LOWER, ARM_UPPER, fk, palmPoint } from "../../ik";
import { bellyOf, type BodyType, type Build } from "../../../character/outfit";
import { smooth } from "../../sequence";
import { hunch } from "../../stance";
import { ISO } from "../../../scene/camera";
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
  // Over the board's far rows and corners (a 19×19 board is 44 cm deep, its far edge a metre from the seat) the
  // seated arm fell short however it bent (263 of the 361 points, by up to 19 cm). The body leans further over the
  // board (`lean`, a hunch on top of the chess reach's) and slides forward on the stool (`slide`, metres), as far as
  // it takes the right shoulder to within `slack` of the arm's full length from the point, never more (`steps` of
  // bisection, measured with the hand on the point at gesture time `at`). The lean comes in over `carry` (gesture
  // time), as the hand carries the stone out from the bowl, and goes over `home`, once the stone is let go: leant over
  // from the start, the shoulder came down over the bowl and the arm could not fold under it; leaving later, the
  // forearm came down on the bowl on its way home.
  // Leant over the far rows the head went down and round after the stone, its face turned from the live camera for
  // most of a second (tests/anim/faces.test.ts). While it leans the head still looks toward the stone, aimed `lift`
  // metres from it toward the camera (scene/camera.ts ISO), held at least `hold` firmly, both in full from `full` of
  // the lean on. Aimed 0.5 m out at 0.8, the head came far enough over the reaching right arm that the arm's fit
  // (anim/fit.ts: the arms keep clear of the head) pushed the forearm off it and down into the board's grid lines
  // (tests/anim/clip-accessories, the male body).
  over: { lean: 1.6, slide: 0.14, belly: 20, slack: 0.05, steps: 12, at: 0.7, carry: [0.25, 0.65] as [number, number], home: [0.7, 0.9] as [number, number], lift: 0.3, hold: 0.9, full: 0.2 },
};

// The chess reach's own hold at full reach (corridor/chess.ts reachMove: bump(k, 0, 1, 0.55)).
const REACH_HOLD = 0.55;

// The Go gesture's time `k` as the chess reach's: the same up to the stone's release (CHESS.drop), then straight on
// to the hand's way home, which takes the rest of the window. The chess reach holds the empty hand on the point a
// little after the release, and on the Go board's far rows its way home at that pace (the hand coming back from a
// metre off, the elbow swinging down as it goes) popped the forearm (the sweep's pop limit). The chess reach's frames
// skipped are all the same frame (the stone let go, the reach full, the lift down), so nothing jumps where they are
// left out; the Go leans run on `k` itself.
function homeward(k: number): number {
  const release = CHESS.drop[1];
  const back = (1 + REACH_HOLD) / 2;
  return k <= release ? k : back + ((k - release) * (1 - back)) / (1 - release);
}

type Over = { lean: number; slide: number };

// How much further forward a body's belly comes than its medium body's front, metres, never below zero (a large
// build's belly, outfit.ts bellyOf). It lives here, with the moves, off the startup path.
function frontDeep(body: BodyType = "male", build: Build = "medium"): number {
  const b = bellyOf(body, build);
  const flat = bellyOf(body, build, true);
  return b && flat ? Math.max(0, b.front - flat.front) : 0;
}

// The full lean over the board for the body playing (GO.over). A belly that comes further forward than the medium
// body's (frontDeep: 3.4 cm on the large builds) takes the lean and the slide down by `belly` per metre of it: leant
// and slid as far as the medium body, its chest went down into the table top at the far rows, and leaning less but
// sliding as far, or sliding less but leaning further, still put it there. That body reaches the far rows short.
function overOf(ctx: Ctx): Over {
  const O = GO.over;
  const k = Math.max(0, 1 - O.belly * (ctx.robot ? 0 : frontDeep(ctx.body, ctx.build)));
  return { lean: O.lean * k, slide: O.slide * k };
}

// The right shoulder's distance past reach of `p` (world) for the frame's body, metres (negative: within reach).
function shortOf(f: Frame, p: Vec3): number {
  const sk = fk(f.body);
  const sh = new THREE.Vector3().setFromMatrixPosition(sk["upperArm.R"]);
  const q = toRoot(f, p);
  return sh.distanceTo(new THREE.Vector3(q[0], q[1], q[2])) - (ARM_UPPER + ARM_LOWER - GO.over.slack);
}

function leanOver(f: Frame, a: number, o: Over): Frame {
  const body = hunch(f.body, o.lean * a);
  body.hips = [body.hips[0], body.hips[1], body.hips[2] + o.slide * a];
  const q = Math.min(1, a / GO.over.full);
  const d = GO.over.lift * q;
  const look = f.look ? { p: [f.look.p[0] + ISO.x * d, f.look.p[1] + ISO.y * d, f.look.p[2] + ISO.z * d] as Vec3, w: Math.max(f.look.w, GO.over.hold * q) } : f.look;
  return { ...f, body, look };
}

// How far over the board (0..1 of GO.over) the seated body `f` has to lean for its right hand to reach `p`: none
// while `p` is within the seated reach, else the least lean that brings the shoulder within reach (bisection).
function overFor(f: Frame, p: Vec3, o: Over): number {
  if (shortOf(f, p) <= 0) return 0;
  if (shortOf(leanOver(f, 1, o), p) > 0) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < GO.over.steps; i++) {
    const m = (lo + hi) / 2;
    if (shortOf(leanOver(f, m, o), p) > 0) lo = m;
    else hi = m;
  }
  return hi;
}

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
  return s.model(sign * B.x, GO_TABLE.top + B.h + up, sign * B.z);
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

function place(s: Spot, sd: Side, who: GoSide, p: number, size: number, shade: "b" | "w", k: number, t: number, o: Over): Frame {
  const from = bowlAt(s, who, GO.grip);
  const to = goPointAt(s, p, size, GO.grip);
  const near = s.model(0, 0, who === "engram" ? 1 : -1);
  const c = center(s);
  const far = Math.hypot(to[0] - c[0], to[2] - c[2]) > GO.far && (to[0] - c[0]) * (near[0] - c[0]) + (to[2] - c[2]) * (near[2] - c[2]) < 0;
  const c2 = center(s);
  const depth = Math.max(0, ((to[0] - c2[0]) * (c2[0] - near[0]) + (to[2] - c2[2]) * (c2[2] - near[2])) / Math.hypot(c2[0] - near[0], c2[2] - near[2]));
  const scale = Math.min(1, depth / (GO_TABLE.grid.d / 2));
  // The chess reach at its own time `q`, the lean for the point's depth at the gesture's time `u`.
  const at = (q: number, u: number) => {
    const g = reachMove(seatedAt(sd, t), from, to, far, GO_STONE_PROPS[shade], q);
    const reach = bump(u, 0, 1, 0.2) * scale;
    if (reach > 0) g.body = hunch(g.body, GO.lean * reach);
    return g;
  };
  const f = at(homeward(k), k);
  // The lean over the board the stone's point needs, with the hand on it (the carry done, the reach full).
  const there = at(GO.over.at, GO.over.at);
  const O = GO.over;
  const over = overFor(there, there.hands.R!.p, o) * smooth((k - O.carry[0]) / (O.carry[1] - O.carry[0])) * (1 - smooth((k - O.home[0]) / (O.home[1] - O.home[0])));
  return over > 0 ? leanOver(f, over, o) : f;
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

// The right arm's own rest as a reach with no weight: its palm, and as its elbow aim the way the arm's own elbow
// bends (not the default aim), so a let-go hand drops out onto the arm's own pose without turning it.
function ownArm(f: Frame): Hand {
  const sk = fk(f.body);
  const sh = new THREE.Vector3().setFromMatrixPosition(sk["upperArm.R"]);
  const el = new THREE.Vector3().setFromMatrixPosition(sk["forearm.R"]);
  const palm = palmPoint(sk, "R");
  const line = palm.clone().sub(sh);
  const along = line.lengthSq() > 1e-9 ? el.clone().sub(sh).projectOnVector(line) : new THREE.Vector3();
  const pole = el.clone().sub(sh).sub(along);
  const rest = restHands(f).R;
  if (pole.lengthSq() < 1e-8) return rest;
  pole.normalize();
  return { ...rest, elbow: [pole.x, pole.y, pole.z] };
}

// A stopped reach comes home: the hand goes from where it was stopped to where the exit's own frame keeps it (its
// own hand, or the arm's rest) over the first half of `k`, held all the way, and only then takes that hand's weight.
// Letting go on the way (its weight falling as it moved up to the chin) handed the arm from the reach to the body's
// own arm while the hand was still out over the board, and the forearm popped where the exit's blend with the
// stopped frame ended (the sweep's cut gate). With no hand of the exit's own, it comes home to the arm's own rest and
// lets go along the arm's own elbow: let go along the default elbow aim, the arm turned as the hand dropped out
// (forearm pops in the boundary streams' cut Go games).
function settle(f: Frame, from: Frame | null, k: number): Frame {
  const a = from?.hands.R;
  if (!a || a.w <= 0) return f;
  const home = f.hands.R ?? ownArm(f);
  const q = smooth(Math.min(1, Math.max(0, k * 2)));
  const e = smooth(Math.min(1, Math.max(0, (k - 0.5) * 2)));
  const ae = a.elbow ?? home.elbow ?? [-0.8, -1, -0.3];
  const he = home.elbow ?? ae;
  const aw = a.wrist ?? [0, 0, 0];
  const hw = home.wrist ?? [0, 0, 0];
  f.hands.R = { ...a, p: lerp3(a.p, home.p, q), w: a.w + (home.w - a.w) * e, elbow: lerp3(ae, he, q), wrist: lerp3(aw, hw, q), twist: (a.twist ?? 0) + ((home.twist ?? 0) - (a.twist ?? 0)) * q };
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
    if (n < seq.length) return place(s, sd, who, seq[n], size, n % 2 === 0 ? "b" : "w", win.k, t, overOf(ctx));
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
  const f = place(s, sd, "engram", g.to, g.size, g.shade, g.k, t, overOf(ctx));
  const reach = bump(g.k, 0, 1, 0.55);
  if (base.look) f.look = { p: lerp3(base.look.p, f.look?.p ?? base.look.p, reach), w: base.look.w + ((f.look?.w ?? base.look.w) - base.look.w) * reach };
  return f;
}

const ALLOW = [
  { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
  { body: /^hand\.R$/, part: /^go\.(stone|stone\.shadow|bowl|bowl\.lid|bowl\.stones|surface|slab|grid\.line|grid\.hoshi|fx\.stone|fx\.shadow|fx\.prisoner)$/ },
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

function instanced(root: THREE.Object3D, name: string, geo: THREE.BufferGeometry, material: THREE.Material, cap: number, shadow: boolean): Pool {
  const meshes = new THREE.InstancedMesh(geo, material, cap);
  meshes.name = name;
  meshes.count = 0;
  meshes.castShadow = shadow;
  meshes.frustumCulled = false;
  root.add(meshes);
  return { meshes, shown: -1 };
}

// Each side's captured stones (the engram's lid holds the owner's colour, the owner's lid the engram's): the board's
// `mine` and `theirs` carry, for Go, the stones the engram and the owner have captured.
function prisoners(st: FxState): { engram: number; owner: number; engramColour: "b" | "w" } | null {
  const v = st.board?.view;
  if (!v || v.game !== "go") return null;
  return { engram: v.mine[0] ?? 0, owner: v.theirs[0] ?? 0, engramColour: v.color === "white" ? "w" : "b" };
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
  // The idle stones and their shadows (a prefix: "go.stone" and "go.stone.shadow").
  const idle = live.parts("go.stone");
  const shownGrid = live.parts("go.grid");
  const inBowls = live.parts("go.bowl.stones");
  const grids = new Map<number, THREE.Group>();
  const pools = new Map<string, Pool>();
  // A grid for a board size the table does not show when idle takes the shown grid's place (that one hidden), at the
  // same inlay.
  const gridOf = (size: number) => {
    let g = grids.get(size);
    if (!g) {
      g = goGrid(size, "go.fx.grid");
      root.add(g);
      grids.set(size, g);
    }
    return g;
  };
  // The board's stones of one colour, and the shadows under all of them (`s`), for a board size.
  const poolOf = (size: number, shade: "b" | "w" | "s") => {
    const key = `${size}${shade}`;
    let p = pools.get(key);
    if (!p) {
      const r = goStoneRadius(size);
      p = shade === "s" ? instanced(root, "go.fx.shadow", goShadowGeometry(r), GO_STONE_MATS.shadow(), size * size, false) : instanced(root, "go.fx.stone", goStoneGeometry(r), GO_STONE_MATS[shade](), size * size, true);
      pools.set(key, p);
    }
    return p;
  };
  const lidOf = (shade: "b" | "w") => {
    const key = `lid${shade}`;
    let p = pools.get(key);
    if (!p) {
      p = instanced(root, "go.fx.prisoner", goStoneGeometry(goStoneRadius(GO_TABLE.shown)), GO_STONE_MATS[shade](), GO_LID_MAX, true);
      pools.set(key, p);
    }
    return p;
  };
  const m = new THREE.Matrix4();
  const tagOf = (points: number[], salt: number) => points.reduce((a, pt, i) => (a * 31 + pt * 7 + i) % 2147483647, salt * 1009 + points.length);
  const lay = (p: Pool, points: number[], size: number, shadow: boolean) => {
    const tag = tagOf(points, size);
    if (p.shown === tag) return;
    p.meshes.count = points.length;
    points.forEach((pt, i) => {
      const [x, z] = goPoint(pt, size);
      p.meshes.setMatrixAt(i, shadow ? goShadowMatrix(m, x, z) : goStoneMatrix(m, x, goStoneBase(), z));
    });
    p.meshes.instanceMatrix.needsUpdate = true;
    p.shown = tag;
  };
  // Captured stones in the lids: for each [side, n], `n` of them (up to a lidful) in the lid on that side (+1 the
  // engram's, -1 the owner's).
  const spill = (p: Pool, lids: [number, number][]) => {
    const tag = tagOf(lids.flat(), 7);
    if (p.shown === tag) return;
    let i = 0;
    for (const [sign, n] of lids)
      for (const [x, y, z] of lidSpots(Math.min(n, GO_LID_MAX))) p.meshes.setMatrixAt(i++, goStoneMatrix(m, sign * GO_TABLE.lid.x + x, GO_TABLE.top + y, sign * GO_TABLE.lid.z + z));
    p.meshes.count = i;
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
    // The engram's bowl holds the colour it plays: black but in a game where it plays white.
    const caught = game ? prisoners(st) : null;
    const swap = caught?.engramColour === "w";
    inBowls.forEach((o, k) => {
      const side = (k === 0) !== swap ? 1 : -1;
      o.position.set(...bowlSpot(side));
      o.rotation.y = side === 1 ? 0 : Math.PI;
    });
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
      lay(p, sh === "b" ? black : white, size, false);
    }
    const shade = poolOf(size, "s");
    shade.meshes.visible = true;
    lay(shade, black.concat(white), size, true);
    if (!caught || caught.engram + caught.owner === 0) return;
    // The engram's lid (+1) holds the stones it took, the owner's colour; the owner's (-1) the engram's colour.
    for (const sh of ["b", "w"] as const) {
      const lids: [number, number][] = sh === caught.engramColour ? [[-1, caught.owner]] : [[1, caught.engram]];
      const p = lidOf(sh);
      p.meshes.visible = true;
      spill(p, lids);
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
