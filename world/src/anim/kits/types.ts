import type * as THREE from "three";
import type { Vec3 } from "../../character/pose";
import type { Box, HouseItem } from "../../house";
import type { Point } from "../../layout";
import type { Placement } from "../../items/spec";
import type { Frame, Solved } from "../frame";
import type { TvView } from "../../protocol/TvView";
import type { BookView } from "../../protocol/BookView";
import type { BoardView } from "../../protocol/BoardView";
import type { DressView } from "../../protocol/DressView";
import type { BodyType, Build } from "../../character/outfit";

export type Group = "general" | "tool" | "activity" | "idle_time" | "chore" | "robot";
export type Phase = "enter" | "loop" | "exit";

export type Spot = {
  id: string;
  kind: string;
  house: HouseItem;
  place: Placement;
  box: Box;
  stand: Point;
  pose: Point;
  look: number;
  poseLook: number;
  lookAt: Point;
  poseLookAt: Point;
  alt: { stand: Point; pose: Point; look: number; lookAt: Point } | null;
  model(x: number, y: number, z: number): Vec3;
  front(right: number, up: number, forward: number, from?: Point, heading?: number): Vec3;
};

export type Origin = { x: number; y: number; heading: number };

export type Staged = { view: BoardView; at: number | null; shift?: number };

/// The tablet's state as its play carries it (body/tablet.rs on the server): the tool on its screen, what the screen
/// waits for, and the play it is held over, drawn still at `at` (seconds).
export type TabletCtx = {
  tool: string | null;
  waiting: "approval" | "answer" | null;
  since: number;
  held: { play: import("../play").Play; at: number } | null;
  /// The tablet play's own start as the server sent it (its screen updates carry the same).
  start?: number;
  /// What the held play's hands hold is set down first and picked up after (kits/tablet/setdown.ts).
  setDown?: boolean;
  /// The held play is a lap: the body stands where it was held.
  standing?: boolean;
  /// The held play is a swim: the swim to the nearest edge takes `seconds` (kits/tablet/swim.ts).
  swim?: { seconds: number } | null;
};

export type Ctx = {
  move: string;
  copy: number;
  spot: Spot | null;
  stops: Spot[];
  origin: Origin;
  robot: boolean;
  back?: number;
  book?: BookView | null;
  board?: Staged | null;
  dress?: DressView | null;
  track?: string | null;
  dish?: string | null;
  walk?: number | null;
  started?: number;
  // The body playing it (none for a robot): a pose that rests the body's own surfaces on something (lying on the
  // grass) reads its proportions.
  body?: BodyType;
  build?: Build;
  tablet?: TabletCtx | null;
};

export type Stopped = { phase: Phase; t: number };

export type Info = { cycle: number; cut: boolean; from: Frame | null; stopped: Stopped | null };

export type Beat = { id: string; at: number };

export type Allow = { body: RegExp; part: RegExp };

export type LegTime = { phase: "enter" | "exit"; kind: string; station: string; dur: number; ease_mm?: number; min_ms?: number; grain_ms?: number };

export type MoveDef = {
  id: string;
  group: Group;
  item: string | null;
  held: string | null;
  enter: number;
  loop: number;
  exit: number;
  stops?: string[];
  marks?: number[];
  legs?: LegTime[];
  beats?: Beat[];
  placed?: "item" | "origin";
  facing?: "pose" | "camera" | "item" | "free";
  allow?: Allow[];
  grips?: string[];
  exitBlend?: number;
  walkOut?: boolean;
  // Where the body rests after a stop at each `step` seconds of the move's enter and first loop (the park's laps,
  // which halt where they were stopped): written into animations.json for the server, computed only when asked.
  halts?: () => { step: number; points: [number, number][] };
  // Named spans of a move the server times by (the tablet's setting down, picking up and climbing out), in seconds.
  spans?: Record<string, number>;
  // Where a swim held for the tablet climbs out (kits/tablet/swim.ts): per `step` seconds of its enter and first
  // loop, in each lane, the deck point at its nearest edge, its heading and the seconds the swim there takes.
  edges?: () => { step: number; lanes: Record<string, [number, number, number, number][]> };
  // A served move (the café's): how far into its enter the guest is seated. An order chained at the same seat
  // starts its move here, so the guest never stands up between two orders (actor.ts, server life_finish).
  seated?: number;
  face?: number;
  open?: number;
  upright?: number;
  startAt?: (s: Spot) => Origin;
  paced?: (walkMms: number) => MoveDef;
  // The same move timed for a variant its play names (the tablet's set-down, its swim to an edge): kits/tablet.ts.
  vary?: (key: string) => MoveDef;
  frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame;
};

export type Seats = { people: number; lit: number[] };

export type FxState = {
  seats?: Seats | null;
  tv?: TvView | null;
  board?: Staged | null;
  dress?: DressView | null;
  started?: number;
  // The move's own clock origin: `started` less any offset it started at (a seated café hand-over starts at its
  // `seated` offset), so the move's time is `time - origin`.
  origin?: number;
  // When the move's loop starts (the actor's clock, seconds) and how long its enter is: a chore's neglect clears
  // against this as the loop runs (scene/neglect.ts).
  loopAt?: number;
  enter?: number;
  walk?: number | null;
  dish?: string | null;
  move: string | null;
  phase: Phase | "idle";
  t: number;
  cycle: number;
  k: number;
  cut: boolean;
  stopped: Stopped | null;
  after: number;
  lit: number;
  flash: number;
  lock: number;
  actor: Solved | null;
  // The body that plays it (its build), for an item that shapes itself to that body (the camp's hammock bed).
  body?: BodyType;
  build?: Build;
  time: number;
  robot: boolean;
};

export type Live = {
  id: string;
  kind: string;
  place: Placement;
  root: THREE.Group;
  model: THREE.Group;
  overlay: THREE.Group;
  extras: THREE.Group[];
  owners: string[];
  part(name: string): THREE.Object3D | null;
  parts(prefix: string): THREE.Object3D[];
  update(s: FxState): void;
  veil?: number;
  // A copy drawn off the scene (the GPU warm-up's lit copies): its effects draw it, but never publish to the state
  // the venues' robots and layers read (TABLE_STATES, PARK_STATES and their clocks), which belongs to the placed items.
  detached?: boolean;
};

export type FxUpdate = (s: FxState) => void;

export type Kit = {
  kind: string;
  moves: MoveDef[];
  face?: number;
  open?: number;
  upright?: number;
  fx?: (live: Live) => FxUpdate;
  build?: (place: Placement) => { model: THREE.Group; extras: THREE.Group[]; owners?: string[] } | null;
};
