import type { Box, P2, Recipe, Venue } from "./kafe.mjs";
export declare const PLAJ: {
  horizon: Box;
  deck: Box;
  pool: { water: Box; lanes: number; steps: P2; reach: number; shell: number };
  lagoon: Box;
  jetty: Box;
  shore: Box;
  stones: { box: Box; stand: P2 };
  benches: { x: P2; ys: number[]; len: number; reach: number };
  loungers: { cols: number[]; rows: number[]; len: number; w: number; reach: number };
  towels: { cols: number[]; rows: number[]; len: number; w: number; reach: number };
  castle: { box: Box; reach: number };
  cabins: Box[];
  towelShelf: { box: Box; reach: number };
  toyRack: { box: Box; reach: number };
};
export declare function plajItems(): Recipe["items"];
export declare function plaj(v: Venue, at: (b: Box) => Box): Recipe;
