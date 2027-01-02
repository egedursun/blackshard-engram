import type { GameView } from "../../protocol";

export type GameCue = "move" | "capture" | "check" | "dice" | "checker" | "hit" | "off" | "stone" | "stones" | "draw" | "win" | "loss" | "drawn" | "clink";

export const GAME_CUE_SOUNDS: Record<GameCue, string> = {
  move: "chess-piece",
  capture: "piece-capture",
  check: "piece-check",
  dice: "dice-roll",
  checker: "checker-place",
  hit: "checker-hit",
  off: "checker-off",
  stone: "go-stone",
  stones: "checker-off",
  draw: "draw-offer",
  win: "game-win",
  loss: "game-loss",
  drawn: "game-draw",
  clink: "ice-glass",
};

export function cuesFor(before: GameView | null, after: GameView | null): GameCue[] {
  if (!after || !before || before.game_id !== after.game_id) return [];
  const out: GameCue[] = [];
  if (after.chess && before.chess && after.chess.history.length > before.chess.history.length) {
    const f = after.chess.history[after.chess.history.length - 1];
    out.push(f.captured ? "capture" : "move");
    if (f.check !== null) out.push("check");
  }
  if (after.dama && before.dama && after.dama.history.length > before.dama.history.length) {
    const f = after.dama.history[after.dama.history.length - 1];
    out.push(f.taken.length > 0 ? "capture" : "move");
  }
  if (after.tavla && before.tavla) {
    const t = after.tavla;
    const b = before.tavla;
    const rolled = t.dice !== null && (b.dice === null || t.dice.join() !== b.dice.join()) && t.pending.length === 0;
    if (rolled) out.push("dice");
    const last = t.history.length > b.history.length ? t.history[t.history.length - 1] : null;
    const placed = t.pending.length > b.pending.length ? t.pending.slice(b.pending.length) : last && last.by === "engram" ? last.hops : [];
    if (placed.some((h) => h.hit)) out.push("hit");
    if (placed.some((h) => h.to === 0)) out.push("off");
    if (placed.length > 0 && !placed.some((h) => h.hit || h.to === 0)) out.push("checker");
  }
  if (after.go && before.go && after.go.history.length > before.go.history.length) {
    const f = after.go.history[after.go.history.length - 1];
    if (f.at !== null) out.push("stone");
    if (f.taken.length > 0) out.push("stones");
  }
  if (after.never && before.never) {
    // Never have I ever: a round turned face up, its last answer in (the owner's click or the engram's reply).
    const done = (r: { owner: boolean | null; engram: boolean | null } | undefined) => !!r && r.owner !== null && r.engram !== null;
    const a = after.never.rounds;
    const b = before.never.rounds;
    if (a.some((r, i) => done(r) && !done(b[i]))) out.push("clink");
  }
  if (after.draw && !before.draw) out.push("draw");
  if (after.outcome && !before.outcome) out.push(after.outcome.winner === "owner" ? "win" : after.outcome.winner === "engram" ? "loss" : "drawn");
  return out;
}
