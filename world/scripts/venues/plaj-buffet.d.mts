import type { Box, P2, Recipe, Venue } from "./kafe.mjs";
export declare const PLAJ_BUFFET: {
  back: Box;
  counter: Box;
  stand: number;
  robot: { id: string; post: P2; spot: [number, number, number] };
  shelf: { box: Box; reach: number };
};
export declare function plajBuffet(v: Venue, at: (b: Box) => Box, out: Recipe): void;
