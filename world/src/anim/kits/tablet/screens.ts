// Which screen the tablet shows: the tool's group's own (presence/phrases.ts TOOL_GROUPS), the home screen between
// tools, the typing screen while the engram writes its answer, a wait, or a game's board. Each screen steps through
// its frames at its own pace, so the helix turns and the terminal scrolls.
import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { toolGroup } from "../../../presence/phrases";
import type { BoardView } from "../../../protocol/BoardView";
import { SCREENS, screenState, TABLET_SIZE, type ScreenKind } from "../../../fx/props/tablet";
import { type Frame, type Held, toWorld } from "../../frame";
import type { Staged, TabletCtx } from "../types";
import { tabletFrame } from "./hold";
import { liftOf } from "./setdown";

export const TYPING = "typing";
const FPS: Partial<Record<ScreenKind, number>> = { dna: 4, computer: 3, typing: 4, listen: 5, song: 4, memory: 2, service: 3, draw: 0.6, web: 0.5, read: 0.4, files: 0.7, reach: 0.8, engrams: 1.5, robots: 1.2, approval: 1.4, answer: 2, ask: 1.5, write: 1.6, remember: 1.2 };

export function screenKind(tablet: TabletCtx | null | undefined, board: boolean): ScreenKind {
  if (tablet?.waiting === "approval") return "approval";
  if (tablet?.waiting === "answer") return "answer";
  const tool = tablet?.tool ?? null;
  if (tool === TYPING) return "typing";
  if (tool) {
    const g = toolGroup(tool);
    const kind = g === "games" ? "game" : g;
    if (kind && kind in SCREENS) return kind as ScreenKind;
    return "home";
  }
  return board ? "game" : "home";
}

/// The screen's state at `t` seconds into the hold.
export function screenAt(tablet: TabletCtx | null | undefined, board: boolean, t: number): { kind: ScreenKind; state: number } {
  const kind = screenKind(tablet, board);
  const frame = Math.floor(Math.max(0, t) * (FPS[kind] ?? 1));
  return { kind, state: screenState(kind, frame) };
}

const BOARD = { margin: 0.012, lift: 0.0016, piece: 0.78 };

/// A board game's board on the tablet's screen (TABLET.md "Oyunlar"): the board's squares, points or lines and the
/// pieces where the game has them, drawn as small pieces laid on the screen.
export function boardOnScreen(base: Frame, held: Staged | null | undefined, opacity: number): Held[] {
  const view = held?.view;
  if (!view || opacity <= 0) return [];
  const T = tabletFrame(base);
  const side = Math.min(TABLET_SIZE.w, TABLET_SIZE.d) - 2 * (TABLET_SIZE.bezel + BOARD.margin);
  const y = liftOf(base);
  const rot = rotOf(base.heading, T.right, T.normal, T.bottom);
  const on = (u: number, v: number, lift: number): Vec3 => {
    const p = T.c.clone().addScaledVector(T.right, u).addScaledVector(T.bottom, v).addScaledVector(T.normal, TABLET_SIZE.h / 2 + lift);
    const w = toWorld(base, [p.x, p.y, p.z]);
    return [w[0], w[1] + y, w[2]];
  };
  const out: Held[] = [];
  const cell = (u: number, v: number, s: number, dark: boolean) => out.push({ kind: dark ? "tablet_cell_dark" : "tablet_cell_light", hand: null, at: on(u, v, BOARD.lift), rot, scale: s, opacity });
  const piece = (u: number, v: number, s: number, light: boolean) => out.push({ kind: light ? "tablet_piece_light" : "tablet_piece_dark", hand: null, at: on(u, v, BOARD.lift * 2), rot, scale: s, opacity });
  if (view.game === "tavla") {
    tavla(view, side, cell, piece);
    return out;
  }
  const n = Math.round(Math.sqrt(view.cells.length));
  const step = side / n;
  const at = (i: number) => -side / 2 + step * (i + 0.5);
  const go = view.game === "go";
  if (!go) for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) cell(at(c), at(r), step, (r + c) % 2 === 1);
  else cell(0, 0, side, false);
  view.cells.forEach((v, i) => {
    if (!v) return;
    const r = Math.floor(i / n);
    const c = i % n;
    const row = view.color === "white" || go ? n - 1 - r : r;
    piece(at(c), at(row), step * BOARD.piece, v[0] === "w");
  });
  return out;
}

function tavla(view: BoardView, side: number, cell: (u: number, v: number, s: number, dark: boolean) => void, piece: (u: number, v: number, s: number, light: boolean) => void): void {
  const step = side / 13;
  const slot = (p: number): { u: number; v: number; dir: number } => {
    const top = p >= 13;
    const i = top ? p - 13 : 12 - p;
    const u = -side / 2 + step * (i + 0.5 + (i >= 6 ? 1 : 0));
    return { u, v: top ? -side / 2 + step / 2 : side / 2 - step / 2, dir: top ? 1 : -1 };
  };
  for (let p = 1; p <= 24; p++) {
    const s = slot(p);
    cell(s.u, s.v + s.dir * step * 1.5, step * 0.8, p % 2 === 0);
  }
  const draw = (counts: number[], light: boolean, own: boolean) => {
    for (let p = 1; p <= 24; p++) {
      const n = Math.min(5, counts[own ? p : 25 - p] ?? 0);
      const s = slot(p);
      for (let i = 0; i < n; i++) piece(s.u, s.v + s.dir * step * i * 0.9, step * 0.8, light);
    }
  };
  const light = view.color === "white";
  draw(view.mine, light, true);
  draw(view.theirs, !light, false);
}

function rotOf(heading: number, right: THREE.Vector3, normal: THREE.Vector3, bottom: THREE.Vector3): Vec3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const w = (p: THREE.Vector3) => new THREE.Vector3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(w(right), w(normal), w(bottom))), "YXZ");
  return [e.x, e.y - heading, e.z];
}
