import "../../../fx/props/park-calm";
import type { FxState, FxUpdate, Live, MoveDef } from "../types";
import { READ_MOVES } from "./calm-read";
import { REST_MOVES } from "./calm-rest";
import { parkSketch } from "./calm-sketch";
import { MAT_MOVES } from "./calm-mat";
import { MUSIC_MOVES } from "./calm-music";
import { notePark } from "./states";

// The park's calm pastimes: a bench and its view (calm-rest), the grass under the trees, the jetty over the pond,
// reading and sketching with the book exchange's stock (calm-read), yoga and meditation on a mat from the rack
// (calm-mat) and music on headphones (calm-music). The shelf's and rack's movable copies are drawn by the stock layer
// (station/park/calm.ts), which reads every destination's state from PARK_STATES.
export const MOVES: MoveDef[] = [...REST_MOVES, ...READ_MOVES, parkSketch, ...MAT_MOVES, ...MUSIC_MOVES];

const note = (live: Live) => (st: FxState) => {
  if (!live.detached) notePark(live.id, st);
};

export const FX: Record<string, (live: Live) => FxUpdate> = {
  park_bench: note,
  park_lawn: note,
  park_mat: note,
  park_jetty: note,
};
