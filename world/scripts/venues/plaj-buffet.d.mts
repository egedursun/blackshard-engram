import type { Box, P2, Recipe, Venue } from "./kafe.mjs";
export declare const PLAJ_BUFFET: {
  back: Box;
  counter: Box;
  end: Box;
  stand: number;
  drinks: Box;
  bin: { x: number; w: number; d: number; depth: number };
  glasses: number;
  ice: { x: number; cup: number };
  board: { x: number; w: number; d: number };
  cutlery: number;
  plates: number;
  bowls: number;
  cabinet: { box: Box; split: number; height: number };
  robot: { id: string; post: P2; work: number; walk: number };
  shelf: { box: Box; reach: number };
};
// The kiosk robot's service entry, in world metres.
export type KioskEntry = {
  id: string;
  counter: string;
  kiosk: {
    back: Box;
    drinks: Box;
    counter: Box;
    end: Box;
    bin: { x: number; w: number; d: number; depth: number };
    glasses: number;
    ice: { x: number; cup: number };
    board: { x: number; w: number; d: number };
    cutlery: number;
    plates: number;
    bowls: number;
    cabinet: { box: Box; split: number; height: number };
    post: P2;
    work: number;
    walk: number;
  };
};
export declare function plajBuffet(v: Venue, at: (b: Box) => Box, out: Recipe): void;
