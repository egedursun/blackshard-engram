import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { CHESS_SQUARE, CHESS_TOP } from "../../../items/corridor";
import { G, M, put } from "../../../items/kit";
import type { Frame } from "../../frame";
import { bump, lerp3, spotOf } from "../kit";
import { spot } from "../../spots";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot, Staged } from "../types";
import { CHESS, CHESS_EXIT, SEATED_AT_TABLE, beckon, chessExit, inHand, mull, reachMove, seatOfSide, seatedAt, sideOf, thinking } from "./chess";
import { sitDown, travel, posed } from "./common";
import { setGeometry } from "../../../scene/geometry";

export const BOARD = {
  gesture: CHESS.move,
  slab: { w: 0.42, d: 0.3, h: 0.012, lift: 0.018 },
  bar: 0.04,
  checker: { r: 0.0115, h: 0.006, step: 0.022, shown: 5 },
  disc: { r: 0.015, h: 0.007 },
  off: { x: 0.24 },
  pool: 32,
  demo: [
    [4, 6],
    [4, 4],
  ] as [number, number][],
  cell: 0.036,
  shift: 0.1,
  far: 4,
};

export const BOARD_ENTER = CHESS.enterStep + CHESS.beckon + CHESS.sit + CHESS.think;
export const BOARD_LOOP = CHESS.mull;
export const BOARD_EXIT = CHESS_EXIT;

export const BAR = 25;
export const OFF = 0;

export function cellAt(s: Spot, sq: [number, number], up = 0): Vec3 {
  return s.model((sq[0] - 3.5) * BOARD.cell, slabTop() + up, (sq[1] - 3.5) * BOARD.cell + BOARD.shift);
}

export function tableSquare(sq: number, color: string): [number, number] {
  const file = sq % 8;
  const rank = Math.floor(sq / 8);
  return color === "white" ? [file, 7 - rank] : [7 - file, rank];
}

function slabTop(): number {
  return CHESS_TOP + BOARD.slab.lift + BOARD.slab.h;
}

export function pointAt(p: number, i: number, own = true): [number, number] {
  const B = BOARD;
  const pw = (B.slab.w - 0.06 - B.bar) / 12;
  const half = B.slab.d / 2 - 0.02;
  const shown = Math.min(i, B.checker.shown - 1);
  const sign = own ? 1 : -1;
  if (p === BAR) return [0, B.shift + sign * (0.03 + shown * B.checker.step * 0.5)];
  if (p === OFF) return [B.off.x, B.shift + sign * (half - B.checker.r)];
  const near = p <= 12;
  const q = near ? p - 1 : 24 - p;
  const x = B.slab.w / 2 - 0.03 - pw / 2 - q * pw - (q >= 6 ? B.bar : 0);
  const z = near ? half - B.checker.r - shown * B.checker.step : -half + B.checker.r + shown * B.checker.step;
  return [x, z + B.shift];
}

function tavlaSpot(s: Spot, p: number, i: number, up = 0): Vec3 {
  const [x, z] = pointAt(p, i);
  return s.model(x, slabTop() + BOARD.checker.h + up, z);
}

export type Gesture = { k: number; from: Vec3; to: Vec3; prop: string; far: boolean };

function localTime(phase: Phase | "idle", t: number, cycle: number): number | null {
  if (phase === "enter") return t;
  if (phase === "loop") return BOARD_ENTER + cycle * BOARD_LOOP + t;
  return null;
}

function stackOf(side: number[], p: number): number {
  return side[p] ?? 0;
}

export function gestureOf(s: Spot, board: Staged | null | undefined, started: number | undefined, phase: Phase | "idle", t: number, cycle: number): Gesture | null {
  const u = localTime(phase, t, cycle);
  if (u === null) return null;
  if (!board) {
    if (phase !== "loop" || cycle % 2 === 0) return null;
    const k = t / BOARD.gesture;
    if (k >= 1) return null;
    const [a, b] = BOARD.demo;
    return { k, from: cellAt(s, a, CHESS.grip), to: cellAt(s, b, CHESS.grip), prop: "chess_black", far: Math.min(a[1], b[1]) < BOARD.far };
  }
  const moved = board.view.moved;
  if (board.at === null || started === undefined || !moved) return null;
  const k = (u - (board.at - started)) / BOARD.gesture;
  if (k < 0 || k >= 1) return null;
  const v = board.view;
  const shade = v.color === "white" ? "white" : "black";
  if (v.game === "tavla") {
    const below = Math.max(0, stackOf(v.mine, moved.from));
    const above = Math.max(0, stackOf(v.mine, moved.to) - 1);
    const deep = (p: number) => p >= 13 && p <= 24;
    return { k, from: tavlaSpot(s, moved.from, below, CHESS.grip), to: tavlaSpot(s, moved.to, above, CHESS.grip), prop: `checker_${shade}`, far: deep(moved.from) || deep(moved.to) };
  }
  const prop = v.game === "dama" ? `dama_${shade}` : `chess_${shade}`;
  const a = tableSquare(moved.from, v.color);
  const b = tableSquare(moved.to, v.color);
  return { k, from: cellAt(s, a, CHESS.grip), to: cellAt(s, b, CHESS.grip), prop, far: Math.min(a[1], b[1]) < BOARD.far };
}

function boardEnter(s: Spot, t: number): Frame {
  const C = CHESS;
  const sd = sideOf(s);
  let u = t;
  if (u < C.enterStep) return travel(sd.stand, sd.front, u / C.enterStep, t, [], C.enterStep);
  u -= C.enterStep;
  if (u < C.beckon) return beckon(posed(sd.front, t), sd, bump(u, 0, C.beckon, 0.4), t);
  u -= C.beckon;
  if (u < C.sit) return sitDown(posed(sd.front, t), seatOfSide(sd), C.front, u / C.sit, t);
  u -= C.sit;
  return thinking(s, sd, Math.min(u, C.think), t);
}

function withGesture(s: Spot, base: Frame, g: Gesture, t: number): Frame {
  const sd = sideOf(s);
  const look = base.look;
  const face = base.face ?? 0;
  const f = reachMove(seatedAt(sd, t), g.from, g.to, g.far, g.prop, g.k);
  const reach = bump(g.k, 0, 1, 0.55);
  if (look) f.look = { p: lerp3(look.p, f.look?.p ?? look.p, reach), w: look.w + ((f.look?.w ?? look.w) - look.w) * reach };
  f.face = face + ((f.face ?? face) - face) * reach;
  return f;
}

export const boardGame: MoveDef = {
  id: SEATED_AT_TABLE,
  group: "idle_time",
  item: "chess_table",
  held: "chess_white",
  enter: BOARD_ENTER,
  loop: BOARD_LOOP,
  exit: BOARD_EXIT,
  stops: ["chess_table"],
  facing: "item",
  exitBlend: 0.3,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^stool\.(cushion|seat)$/ },
    { body: /^hand\.R$/, part: /^(chess\.piece|board\.(piece|checker|slab))$/ },
  ],
  frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
    const s = spotOf(ctx);
    if (phase === "exit") return chessExit(s, t, info);
    const base = phase === "enter" ? boardEnter(s, t) : mull(s, sideOf(s), t, t);
    if (phase === "enter") return base;
    const g = gestureOf(s, ctx.board, ctx.started, phase, t, info.cycle);
    return g ? withGesture(s, base, g, t) : base;
  },
};

type Pool = { meshes: THREE.Mesh[]; used: number };

function take(pool: Pool, root: THREE.Object3D, make: () => THREE.Mesh): THREE.Mesh {
  let m = pool.meshes[pool.used];
  if (!m) {
    m = make();
    pool.meshes.push(m);
    root.add(m);
  }
  pool.used++;
  m.visible = true;
  return m;
}

function settle(pool: Pool): void {
  for (let i = pool.used; i < pool.meshes.length; i++) pool.meshes[i].visible = false;
  pool.used = 0;
}

const PIECE_PROFILES: Record<string, [number, number][]> = {
  p: [[0, 0], [0.012, 0], [0.012, 0.004], [0.007, 0.01], [0.005, 0.022], [0.009, 0.028], [0, 0.036]],
  r: [[0, 0], [0.014, 0], [0.014, 0.005], [0.01, 0.012], [0.009, 0.036], [0.012, 0.038], [0.012, 0.048], [0, 0.048]],
  n: [[0, 0], [0.014, 0], [0.014, 0.005], [0.008, 0.012], [0.007, 0.03], [0.011, 0.042], [0.006, 0.05], [0, 0.052]],
  b: [[0, 0], [0.014, 0], [0.014, 0.005], [0.008, 0.012], [0.006, 0.036], [0.01, 0.046], [0.004, 0.056], [0, 0.06]],
  q: [[0, 0], [0.015, 0], [0.015, 0.005], [0.008, 0.012], [0.006, 0.046], [0.012, 0.056], [0.008, 0.062], [0, 0.066]],
  k: [[0, 0], [0.015, 0], [0.015, 0.005], [0.008, 0.012], [0.006, 0.048], [0.011, 0.054], [0.006, 0.066], [0.004, 0.074], [0, 0.076]],
};

export function boardFx(live: Live) {
  const s = spot(live.id);
  const root = new THREE.Group();
  root.name = "board.root";
  live.root.add(root);
  const white = M.white().clone();
  const ink = M.ink().clone();
  const slab = new THREE.Group();
  slab.name = "board.slab";
  put(slab, G.box(BOARD.slab.w, BOARD.slab.h, BOARD.slab.d), M.dark(), [0, CHESS_TOP + BOARD.slab.lift + BOARD.slab.h / 2, BOARD.shift], { name: "board.slab" });
  put(slab, G.box(BOARD.bar, BOARD.slab.h * 0.6, BOARD.slab.d), M.trim(), [0, slabTop() + BOARD.slab.h * 0.3, BOARD.shift], { name: "board.slab" });
  const tri = new THREE.Shape();
  tri.moveTo(-0.5, 0);
  tri.lineTo(0.5, 0);
  tri.lineTo(0, 1);
  tri.closePath();
  const pw = (BOARD.slab.w - 0.06 - BOARD.bar) / 12;
  const len = BOARD.slab.d / 2 - 0.04;
  for (let p = 1; p <= 24; p++) {
    const [x] = pointAt(p, 0);
    const near = p <= 12;
    const z = BOARD.shift + (near ? BOARD.slab.d / 2 - 0.02 : -BOARD.slab.d / 2 + 0.02);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(tri), p % 2 ? M.shell() : M.cushion());
    mesh.name = "board.slab";
    mesh.scale.set(pw * 0.92, len, 1);
    mesh.rotation.set(-Math.PI / 2, 0, near ? 0 : Math.PI);
    mesh.position.set(x, slabTop() + 0.0006, z);
    slab.add(mesh);
  }
  slab.visible = false;
  root.add(slab);
  const grid = new THREE.Group();
  grid.name = "board.grid";
  const side = BOARD.cell * 8;
  put(grid, G.box(side + 0.024, BOARD.slab.h, side + 0.024), M.dark(), [0, CHESS_TOP + BOARD.slab.lift + BOARD.slab.h / 2, BOARD.shift], { name: "board.slab" });
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      put(grid, G.box(BOARD.cell - 0.0015, 0.003, BOARD.cell - 0.0015), (r + c) % 2 ? M.shell() : M.cushion(), [(c - 3.5) * BOARD.cell, slabTop() + 0.0015, (r - 3.5) * BOARD.cell + BOARD.shift], { name: "board.slab" });
    }
  grid.visible = false;
  root.add(grid);
  const pieces: Pool = { meshes: [], used: 0 };
  for (let i = 0; i < BOARD.pool; i++) {
    const m = new THREE.Mesh(G.cyl(BOARD.checker.r, BOARD.checker.r, BOARD.checker.h, 20), white);
    m.visible = false;
    m.frustumCulled = false;
    pieces.meshes.push(m);
    root.add(m);
  }
  const shared: Record<string, THREE.BufferGeometry> = {};
  const geo = (key: string, make: () => THREE.BufferGeometry) => (shared[key] ??= make());
  const model = live.parts("chess.piece");
  const squares = live.parts("chess.square").concat(live.parts("chess.rim"));
  const place = (m: THREE.Mesh, p: Vec3) => m.position.set(p[0], p[1], p[2]);
  const origin = s.model(0, 0, 0);
  const axis = s.model(1, 0, 0);
  for (const g of [slab, grid]) {
    g.position.set(origin[0], origin[1], origin[2]);
    g.rotation.y = Math.atan2(-(axis[2] - origin[2]), axis[0] - origin[0]);
  }
  const scale = BOARD.cell / CHESS_SQUARE;
  return (st: FxState) => {
    const board = st.move === SEATED_AT_TABLE && st.phase !== "idle" ? (st.board ?? null) : null;
    for (const o of model) o.visible = board === null;
    slab.visible = board?.view.game === "tavla";
    grid.visible = board !== null && !slab.visible;
    for (const o of squares) o.visible = board === null;
    if (!board) {
      settle(pieces);
      return;
    }
    const v = board.view;
    const g = gestureOf(s, board, st.started, st.phase, st.t, st.cycle);
    const moved = g && v.moved ? v.moved : null;
    const hidden = moved && g ? inHand(g.k) > 0 || g.k < CHESS.grab[0] : false;
    const early = moved && g ? g.k < CHESS.grab[0] : false;
    if (v.game === "tavla") {
      for (const [side, own] of [
        [v.mine, true],
        [v.theirs, false],
      ] as [number[], boolean][]) {
        for (let p = 0; p <= BAR; p++) {
          const at = own ? p : p === BAR || p === OFF ? p : 25 - p;
          const n = p === OFF ? 15 - side.slice(1).reduce((a, b) => a + b, 0) : (side[p] ?? 0);
          for (let i = 0; i < n; i++) {
            const top = own && moved && at === moved.to && i === n - 1;
            if (top && hidden && !early) continue;
            const spotAt = top && early ? pointAt(moved.from, Math.max(0, v.mine[moved.from] ?? 0)) : pointAt(at, i, own);
            const lightSide = (v.color === "white") === own;
            const m = take(pieces, root, () => new THREE.Mesh());
            setGeometry(m, geo("checker", () => G.cyl(BOARD.checker.r, BOARD.checker.r, BOARD.checker.h, 20)));
            m.material = lightSide ? white : ink;
            m.name = "board.checker";
            m.rotation.set(0, 0, 0);
            m.scale.setScalar(1);
            const rise = at === OFF ? i : Math.max(0, i - BOARD.checker.shown + 1);
            place(m, s.model(spotAt[0], slabTop() + BOARD.checker.h / 2 + rise * BOARD.checker.h, spotAt[1]));
          }
        }
      }
      settle(pieces);
      return;
    }
    v.cells.forEach((cell, sq) => {
      if (!cell) return;
      const isMoved = moved !== null && sq === moved.to;
      if (isMoved && hidden && !early) return;
      const at = tableSquare(isMoved && early ? moved.from : sq, v.color);
      const lightSide = cell[0] === "w";
      const m = take(pieces, root, () => new THREE.Mesh());
      m.name = "board.piece";
      m.material = lightSide ? white : ink;
      m.rotation.set(0, 0, 0);
      m.scale.setScalar(1);
      const p = cellAt(s, at, 0);
      if (v.game === "dama") {
        const king = cell === cell.toUpperCase();
        setGeometry(m, geo(king ? "king" : "man", () => G.cyl(BOARD.disc.r, BOARD.disc.r, king ? BOARD.disc.h * 2 : BOARD.disc.h, 24)));
        place(m, [p[0], p[1] + (king ? BOARD.disc.h : BOARD.disc.h / 2), p[2]]);
      } else {
        const kind = cell[1] ?? "p";
        setGeometry(m, geo(`chess-${kind}`, () => G.lathe(`board.piece.${kind}`, PIECE_PROFILES[kind] ?? PIECE_PROFILES.p, 16)));
        m.castShadow = true;
        m.scale.setScalar(scale);
        place(m, p);
      }
    });
    settle(pieces);
  };
}
