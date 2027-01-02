import data from "../../protocol/pong.json";

// Beer pong's table, cups and ball (the server's rules/pong.rs, exported as src/protocol/pong.json): the terrace's
// table (items/pong/models.ts), the pane's scene (panel/games/aim/pong-scene.ts) and the World's move
// (anim/kits/terrace/pong.ts) all draw from these, so every cup stands where the engine scores it and every ball flies
// the arc the engine threw.
//
// Two frames:
// - the rack frame (the engine's, millimetres): x across toward the thrower's right, y in from the defending end of
//   the table toward the thrower; a cup is [label, x, y];
// - the table's model frame (metres): x across the table, z along it, y up from the floor; the engram's end is +z
//   (the table faces its stand, layout/ev-yerlesimi.json beer_pong_table), the owner's end -z.

const mm = (v: number) => v / 1000;

export type Side = "owner" | "engram";

export type RackCup = [number, number, number];

export const PONG = {
  table: { length: data.table.length, width: data.table.width, height: data.table.height, top: 0.028, apron: 0.05, leg: 0.036, inset: 0.09, brace: 0.03, seam: 0.004, border: 0.012, line: 0.006, trim: 0.012, lip: 0.002 },
  cup: { rim: mm(data.cup.rim), inner: mm(data.cup.inner), base: mm(data.cup.base), h: mm(data.cup.height), beer: mm(data.cup.beer), floor: 0.004, roll: 0.0021 },
  ball: mm(data.ball),
  back: mm(data.back),
  release: data.release,
  gravity: data.gravity,
  speed: data.speed,
  clean: mm(data.clean),
  // How much of a release's speed away from the depth's natural one the owner's throw is worked out at (none: the rest
  // lands short or long), the natural lob's launch angle, and the power meter (rules/pong.rs METER).
  ownerFeel: data.owner_feel,
  naturalPitch: data.natural_pitch,
  meter: { cycle: data.meter.cycle, band: data.meter.band_mm },
  // The owner's aim sway at the rack (mm): aim/rules.ts PONG_SWAY.
  swayMm: data.sway_mm,
  // A ball on a rim goes in with this chance at the rim's inner edge, falling off to none at its outer edge (its power).
  rimIn: data.rim_in,
  rack: data.rack as RackCup[],
  small: data.small as RackCup[],
  playout: data.playout_ms / 1000,
  // The rinse cup each end keeps its ball in between throws: on the thrower's right beside the rack's middle row, clear
  // of its painted triangle; the engram stacks its empties in the same place on its left (anim/kits/terrace/pong.ts).
  rinse: { x: 0.245, z: 0.18, rim: 0.034, base: 0.028, h: 0.085, water: 0.055 },
};

const T = PONG.table;

/// The rim plane: the cups' mouths, where the engine scores a ball (metres above the floor).
export function rimY(): number {
  return T.height + PONG.cup.h;
}

/// A rack point of the cups `side` defends, in the table's model frame: [x, z] (metres). The owner throws at the
/// engram's cups from the -z end, its right toward -x; the engram throws at the owner's from +z, its right toward +x.
export function rackLocal(side: Side, x: number, y: number): [number, number] {
  return side === "engram" ? [-mm(x), T.length / 2 - mm(y)] : [mm(x), -T.length / 2 + mm(y)];
}

/// Where the thrower of `side` releases the ball, in the table's model frame (the side throwing, not defending).
export function releaseLocal(thrower: Side): [number, number, number] {
  const z = T.length / 2 + PONG.release.back;
  return [0, PONG.release.height, thrower === "engram" ? z : -z];
}

/// A throw's launch (the engine's pitch, yaw and speed) as a velocity in the table's model frame, thrown from
/// `thrower`'s end toward the other: yaw turns toward the thrower's right.
export function launchLocal(thrower: Side, pitch: number, yaw: number, speed: number): [number, number, number] {
  const h = speed * Math.cos(pitch);
  const up = speed * Math.sin(pitch);
  const along = h * Math.cos(yaw);
  const across = h * Math.sin(yaw);
  // The owner faces +z with its right toward -x; the engram faces -z with its right toward +x.
  return thrower === "owner" ? [-across, up, along] : [across, up, -along];
}

/// The ball's place `t` seconds after the release, gravity only (the engine's flight).
export function flightAt(from: [number, number, number], v: [number, number, number], t: number): [number, number, number] {
  return [from[0] + v[0] * t, from[1] + v[1] * t - 0.5 * PONG.gravity * t * t, from[2] + v[2] * t];
}

// The party cup's turned shape (metres, base up): the outer wall in the cup's red, with its two moulded steps; the
// inner wall in its white, from under the rolled rim down to the floor; the rolled rim a white bead round the mouth.
export const CUP_OUTER: [number, number][] = [
  [0, 0],
  [0.03, 0],
  [0.0306, 0.004],
  [0.0354, 0.046],
  [0.0366, 0.0475],
  [0.0404, 0.079],
  [0.0416, 0.0805],
  [0.0452, 0.113],
  [0.0458, 0.1175],
];

export const CUP_INNER: [number, number][] = [
  [0.0447, 0.1178],
  [0.0442, 0.112],
  [0.0396, 0.079],
  [0.0352, 0.0465],
  [0.0296, 0.0055],
  [0, 0.0055],
];

/// The inner wall's radius at a height in the cup (metres from its base).
export function innerAt(y: number): number {
  const p = [...CUP_INNER].reverse().filter(([r]) => r > 0);
  if (y <= p[0][1]) return p[0][0];
  for (let i = 1; i < p.length; i++) if (y <= p[i][1]) return p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * (y - p[i - 1][1])) / (p[i][1] - p[i - 1][1]);
  return p[p.length - 1][0];
}

/// The beer's surface in a cup `level` (0 empty .. 1 full) deep: from the floor up to the full cup's line.
export function beerTop(level: number): number {
  return CUP_INNER[CUP_INNER.length - 1][1] + 0.0005 + PONG.cup.beer * Math.max(0, Math.min(1, level));
}
