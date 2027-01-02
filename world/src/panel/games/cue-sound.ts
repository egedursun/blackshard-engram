import type { GameView } from "../../protocol";
import { cuesFor, GAME_CUE_SOUNDS, type GameCue } from "./cues";
import { playCue, preloadCues } from "./skill3d/sound";

export const GAME_CUE_GAIN: Record<GameCue, number> = {
  move: 0.5,
  capture: 0.55,
  check: 0.45,
  dice: 0.5,
  checker: 0.5,
  hit: 0.55,
  off: 0.5,
  stone: 0.5,
  stones: 0.45,
  draw: 0.4,
  win: 0.45,
  loss: 0.4,
  drawn: 0.4,
  clink: 0.35,
};

export function preloadGameCues(): void {
  preloadCues([...new Set(Object.values(GAME_CUE_SOUNDS))]);
}

export function playGameCues(cues: GameCue[]): GameCue[] {
  const played: GameCue[] = [];
  for (const c of new Set(cues)) if (playCue(GAME_CUE_SOUNDS[c], { gain: GAME_CUE_GAIN[c] })) played.push(c);
  return played;
}

// The cues of one change of the game (games/store.ts onTurn), played.
export function playTurn(before: GameView | null, after: GameView | null): GameCue[] {
  const cues = cuesFor(before, after);
  return cues.length > 0 ? playGameCues(cues) : [];
}
