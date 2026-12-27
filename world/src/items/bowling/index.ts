import { OPEN_FRONT } from "../access-rules";
import type { ModelSpec } from "../spec";
import { ballReturn, gantry, hood, kickback, laneDecor, laneItem } from "./lane";
import { ballRack, bucketSeats, frontDesk, pinStatue, shoeCubby, sideTable } from "./lounge";

export const ITEMS: Record<string, ModelSpec> = {
  bowling_lane: { build: laneItem },
};

export const DECOR: Record<string, ModelSpec> = {
  "bowling pisti": { build: laneDecor, front: "south" },
  "pin makinesi": { build: hood, front: "south" },
  "pist yan duvari": { build: kickback, front: "none" },
  "skor kulesi": { build: gantry, front: "south" },
  "top donus": { build: ballReturn, front: "none" },
  "bowling koltuklari": { build: bucketSeats, front: "east" },
  "bowling masasi": { build: sideTable, front: "none" },
  "top rafi": { build: ballRack, front: "wall", access: OPEN_FRONT },
  "ayakkabi rafi": { build: shoeCubby, front: "wall", access: OPEN_FRONT },
  "bowling tezgahi": { build: frontDesk, front: "south" },
  "dev lobut": { build: pinStatue, front: "none" },
};
