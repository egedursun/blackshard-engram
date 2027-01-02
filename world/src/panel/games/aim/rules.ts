import { PONG } from "../../../items/pong/dims";

export { AIM_TONES, DRIFT_TONES } from "../../../scene/theme";

export const AIM_BUDGET = { darts: 45, archery: 60, pong: 55 };

export const DART_SCENE = {
  bull: 1.73,
  oche: 2.37,
  board: 0.2255,
  double: [0.162, 0.17] as [number, number],
  triple: [0.099, 0.107] as [number, number],
  outer: 0.0159,
  bull_: 0.00635,
  numbers: [0.182, 0.214] as [number, number],
  backboard: 0.74,
  eye: [0.035, 1.67, 2.24] as [number, number, number],
  fov: 19,
  handFov: 52,
  hand: { pos: [0.09, -0.085, -0.36] as [number, number, number], rot: [0.04, 0.05, 0] as [number, number, number] },
  cocked: { pos: [0.1, -0.05, -0.25] as [number, number, number], rot: [0.3, 0.07, 0.05] as [number, number, number] },
  pushed: { pos: [0.07, -0.06, -0.46] as [number, number, number], rot: [-0.04, 0.03, 0] as [number, number, number] },
  thrower: { at: [-0.06, 0, 2.62] as [number, number, number] },
  over: { eye: [1.45, 1.9, 4.7] as [number, number, number], look: [-0.12, 1.62, 0.6] as [number, number, number], fov: 24 },
  push: { offset: [0.5, 0.08, 0.8] as [number, number, number], ahead: 0.16, fov: 26 },
  land: { back: 0.62, fov: 20 },
  reticle: { size: 0.02, bar: 0.012, line: 0.004, engram: 1.5 },
  darts: 8,
};

export const DART_INPUT = {
  keyStep: 4,
  keyCoarse: 16,
  cycle: 1.1,
  sweet: [0.45, 0.55] as [number, number],
  flight: 0.34,
  natural: 6,
  speed: [3, 9] as [number, number],
  wait: 2500,
  shaky: 0.5,
};

export const SWAY = {
  freq: [0.23, 0.41, 0.67, 1.1] as number[],
  weight: [0.55, 0.28, 0.12, 0.05] as number[],
  breath: 0.25,
  breathShare: 0.35,
  tremorHz: 9,
  tremorShare: 0.04,
};

export const DART_SWAY = { mm: 33, cap: 110, settle: [0.3, 0.8] as [number, number], steady: 0.9, grow: 0.8, breath: 0.15, shake: 0.35 };

export const BOW_SWAY = { cm: 24, cap: 90, settle: [0.4, 1.2] as [number, number], steady: 3.5, grow: 2.5, sag: 1.8, sagFrom: 4 };

export const BOW_SCENE = {
  distance: 50,
  face: 1.22,
  faceLift: 0.03,
  band: 0.012,
  faceLine: 0.0035,
  centre: 1.3,
  tilt: 0.2,
  lanes: [-7.5, -5, -2.5, 0, 2.5, 5, 7.5],
  eye: [0, 1.58, 0.05] as [number, number, number],
  wideFov: 34,
  aimFov: 7,
  far: 220,
  rest: { pos: [-0.27, -0.36, -0.95] as [number, number, number], rot: [-0.25, 0.2, 0.25] as [number, number, number] },
  chase: { back: 0.5, up: 0.14, side: 0.33, ahead: 2, fov: 40, gap: 0.9, settle: [0.82, 1] as [number, number], end: [0.06, 0.18, 2.9] as [number, number, number], behind: { from: 0.4, to: 0.78, back: 1.3, up: 0.2, side: 0.04 } },
  close: { distance: 2.4, fov: 30, side: 0.6, up: 0.3, zoomFov: 14, zoomIn: 0.5 },
  view: { fov: 44, near: 0.01, far: 6, shift: [0.055, -0.02, 0] as [number, number, number], cant: -0.17, clear: 6 },
  loose: { hold: 0.2, fov: 13, kick: 0.45, roll: 0.14, kickTime: 0.26, push: 0.08, drop: 0.05, shake: 0.0035 },
  string: { amp: 0.014, hz: 13, decay: 0.09 },
  quiver: { time: 0.55, hz: 10, amp: 0.045 },
  trail: { points: 48, width: 0.024, tail: 0.3, px: 0.0045, linger: 0.9 },
  streamers: [10, 20, 30, 40],
  over: { eye: [2.4, 1.6, 0.25] as [number, number, number], look: [-0.1, 1.38, -0.45] as [number, number, number], fov: 34 },
  archer: { at: [0, 0, 0.25] as [number, number, number] },
  drift: { count: 90, height: [0.15, 1.3] as [number, number], spread: 14, depth: 46 },
  arrows: 10,
};

export const WIND_STEP = 5;

export const BOW_PHYSICS = { speed: 56, drag: 0.00167, distance: 50, gravity: 9.81, brace: 0.31, drawMin: 0.36 };

export const PANE_ARROW = {
  length: 0.74,
  bury: 0.08,
  shaft: { r: 0.0072, sides: 6 },
  head: { len: 0.062, r: 0.0165, collar: 0.014, sides: 4 },
  vane: { len: 0.135, high: 0.03, thick: 0.0018, from: 0.032 },
  nock: { len: 0.028, r: 0.0098 },
  crest: { len: 0.045, gap: 0.012 },
};

export const WIND_HUD = { full: 6, bars: 5, ring: 22 };

export const BOW_INPUT = {
  drawTime: 0.8,
  full: 0.98,
  letDown: 0.3,
  follow: 14,
  keyStep: 1.5,
  aimFov: 5,
  drawFov: 4.4,
  afterLoose: 0.3,
  wait: 2500,
};

export const ROUTINE = {
  min: 0.8,
  max: 2.2,
  darts: { settle: [0.2, 0.35], aim: [0.35, 0.65], pause: [0.1, 0.3], draw: [0.15, 0.2], push: [0.1, 0.1], beat: [0.45, 0.55] } as Record<string, [number, number]>,
  follow: { aim: [0.35, 0.55], pause: [0.1, 0.2], beat: [0.45, 0.55] } as Record<string, [number, number]>,
  archery: { nock: [0.25, 0.35], raise: [0.3, 0.4], draw: [0.45, 0.6], hold: [0.4, 0.8], loose: [0.05, 0.05], beat: [0.6, 0.7] } as Record<string, [number, number]>,
  pushIn: 0.3,
  behind: 3,
};

// Beer pong's pane (pong-scene.ts), in the table's frame (items/pong/dims.ts: the owner's end at z -1.22, the engram's
// at +1.22, metres): the engram's place and its throw and drink, the owner's and the watching camera, the owner's hand.
export const PONG_SCENE = {
  back: 2.7,
  rig: {
    z: 1.66,
    palm: [0, -0.085, 0.025] as [number, number, number],
    throw: {
      low: [0.2, 1.02, -0.22],
      aim: [0.15, 1.42, -0.3],
      back: [0.19, 1.56, -0.12],
      follow: [0.05, 1.18, -0.62],
    },
    // Waiting: the weight shift from foot to foot (rad/s, metres, rad at the hips) and the breath.
    idle: { shift: 0.9, sway: 0.018, hips: 0.035, breath: 0.025, breathRate: 1.7 },
    // A reaction's wrist places (metres across from its middle, up from the floor, along toward the owner from its
    // stand; negative is toward the owner) and the elbows' pull.
    react: {
      cheer: { wrist: [0.26, 1.98, -0.02], pole: [0.9, 1.7, 0.1] },
      shrug: { wrist: [0.38, 1.02, -0.2], pole: [0.7, 1.0, 0.3] },
      wince: { wrist: [0.07, 1.5, -0.2], pole: [0.6, 1.1, -0.3] },
    } as Record<"cheer" | "shrug" | "wince", { wrist: [number, number, number]; pole: [number, number, number] }>,
    // The drink: the palm on the cup's outer wall (`wall` out from its axis), the elbow's pull with the hand down at
    // the table and up at the face (metres across from the stand, up from the floor, along from it, negative toward the
    // owner), the fingers' way round the upright cup (across, up, along; they turn with the cup as it tips), and, setting
    // the empty down at the corner (`aside`), how far left of it the body comes to stand (`set`), so it is in reach.
    drink: { marks: [0.2, 0.38, 0.8, 0.94], tip: 1.55, grip: 0.06, lips: [0, 0.06, 0.14] as [number, number, number], aside: [0.12, 0, -0.06], step: 0.22, side: 0.1, bend: [0.46, 0.2, 0.16] as [number, number, number], wall: 0.042, set: 0.12, pole: [[0.5, 0.85, 0.05], [0.3, 0.9, -0.35]] as [number, number, number][], fingers: [-0.5, 0, -0.85] as [number, number, number] },
  },
  // Aiming: close on the engram's rack, the cups large (as the darts and archery panes frame their targets).
  owner: { eye: [-0.16, 1.5, -1.45] as [number, number, number], at: [0.0, 0.97, 1.02] as [number, number, number], fov: 15 },
  // The owner's ball down: pulled back to the engram behind its rack, its reaction and its drink.
  react: { eye: [-0.28, 1.56, -1.5] as [number, number, number], at: [0.02, 1.05, 1.0] as [number, number, number], fov: 34 },
  watch: { eye: [-0.82, 1.78, -2.4] as [number, number, number], at: [0.06, 0.98, 0.25] as [number, number, number], fov: 50 },
  blend: 0.28,
  hand: {
    fov: 52,
    // The held ball in the aiming view's lower right corner, clear of the rack; back a little as the throw is cocked.
    aim: { pos: [0.17, -0.155, -0.5] as [number, number, number], rot: [0, 0, 0] as [number, number, number] },
    cocked: { pos: [0.18, -0.135, -0.43] as [number, number, number], rot: [0, 0, 0] as [number, number, number] },
    pushed: { pos: [0.15, -0.08, -0.65] as [number, number, number], rot: [0, 0, 0] as [number, number, number] },
    ball: [0.004, 0.012, -0.01] as [number, number, number],
  },
  reticle: { size: 0.075, bar: 0.034, line: 0.016, ring: 0.046, band: 0.012 },
  arc: { w: 156, h: 58, steps: 28, top: 2.35, floor: 0.6 },
  splash: { drops: 18, r: 0.0065, up: 1.15, out: 0.32, life: 0.6 },
  cups: 24,
  levels: 10,
  light: { hemi: 0.42, spot: 17, key: 0.45, warm: 4 },
};

// The owner's throw: the arrow keys' steps (mm at the rack), the hold past steady that reads as shaky, how long the ball
// flies on the pane's guess before the engine answers, the aim's reach. The meter (its cycle and the sweet band for
// each depth) is the engine's (items/pong/dims.ts PONG.meter, pong-state.ts `sweetOf`).
export const PONG_INPUT = {
  keyStep: 4,
  keyCoarse: 18,
  shaky: 0.5,
  wait: 2600,
  aim: { x: [-260, 260] as [number, number], y: [-40, 700] as [number, number], start: [0, 140] as [number, number] },
};

// The owner's hand: its sway at the rack (the engine's rules/pong.rs OWNER_SWAY_MM, which its calibration plays with).
export const PONG_SWAY = { mm: PONG.swayMm, cap: 100, settle: [0.3, 0.8] as [number, number], steady: 0.9, grow: 0.8, breath: 0.15, shake: 0.35 };

// The beats of a thrown ball's play in the pane (seconds): the engram's routine, what follows a cup going in (the
// engram drinks its own, the owner's comes off the table), a re-rack's slide and overtime's new racks.
export const PONG_BEATS = {
  routine: { settle: [0.25, 0.4], aim: [0.45, 0.75], pause: [0.1, 0.25], draw: [0.2, 0.26], push: [0.12, 0.14] } as Record<string, [number, number]>,
  follow: 0.45,
  pull: 0.12,
  // The owner's ball away: the close aiming view pulls back this long after the release.
  settle: 0.12,
  // The engram's reactions to its own throw: a cheer for a cup, a shrug for a miss.
  cheer: 1.5,
  shrug: 1.1,
  wobble: 0.8,
  drink: 3.3,
  remove: 1.1,
  rerack: 0.7,
  rack: 0.55,
  after: 0.35,
  reduced: 0.25,
  // A missed ball is followed from this long before it reaches the rim plane to where it comes to rest (items/pong/
  // path.ts: past the rack, off the table's end or side, the floor and the roll), held there a moment, and the view is
  // given this long to ease back before the play is over.
  followLead: 0.12,
  followHold: 0.35,
  followBack: 0.75,
};

// Beer pong's presentation timeline (pong-timeline.ts): the throws play one after another in the server's order, and
// the owner's controls unlock only once every earlier throw has played out. A backlog (after a reconnect or a tab
// return) catches up: with `catchUpFrom` or more throws waiting behind the one playing it plays at `catchUpRate`, and
// past `keep` waiting the oldest are settled at once. A quick engram's four balls of a balls-back turn (they can come
// in within a few milliseconds of each other) all play, the first a little faster.
export const PONG_TIMELINE = { catchUpFrom: 3, catchUpRate: 2, keep: 6 };

// The follow camera on a missed ball (pong-scene.ts): the view stands back along the ball's way and to the side,
// raised, and keeps the ball in the middle (its aim eases in `look` s, its place in `eye` s, as the archery pane's
// chase does).
export const PONG_FOLLOW = { side: -1.35, back: 1.05, up: 0.75, floor: 1.15, fov: 44, look: 0.07, eye: 0.3 };

export const RESULT_MS = { darts: 500, archery: 1400, reduced: 300, card: 1100, impact: 1600, timing: 1800 };
