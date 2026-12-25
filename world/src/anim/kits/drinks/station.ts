import type { Vec3 } from "../../../character/pose";
import { COUNTER_H } from "../../../items/salon";
import { toLocal } from "../../../items/place";
import type { Point } from "../../../layout";
import type { Root } from "../bar/common";
import { synthStation } from "../salon/synth";
import type { Spot } from "../types";

export const STATION = {
  synth: { glass: { x: -0.19, z: 0.19 }, src: { x: 0, z: 0.19 }, pick: { x: -0.05, z: 0.2 }, lean: 0, reach: 0.05, work: { x: -0.06, ahead: 0, left: 0.03, right: -0.13 }, ceiling: 1.44 },
  coffee: {
    grate: { x: 0, y: 0.92, z: 0.13 },
    rest: { x: -0.27, z: 0.25 },
    left: { x: -0.45, z: 0.22 },
    right: { x: 0.33, z: 0.24 },
    spout: 1.19,
    button: { x: -0.05, y: 1.065, z: 0.122 },
    wand: { x: 0.165, y: 1.03, z: 0.14 },
    mid: -0.06,
    far: 0.2,
    lean: 0.36,
    side: { x: -0.13, z: 0.262 },
  },
};

export type Station = {
  hot: boolean;
  look: number;
  home: Root;
  turn: Root;
  work: Root;
  low: Root;
  workL: Root;
  workR: Root;
  mid: Root;
  far: Root;
  glass: Vec3;
  pick: Vec3;
  tapGlass: Vec3;
  src: Vec3;
  left: Vec3;
  side: Vec3;
  right: Vec3;
  spout: Vec3;
  tap: Vec3;
  button: Vec3;
  wand: Vec3;
  ceiling: number;
  away: Vec3;
};

function along(s: Spot, x: number, lean = 0, ahead = 0): Root {
  const local = toLocal(s.place, s.stand.x, s.stand.y);
  const at = s.model(x, 0, local[1] - ahead);
  const front = s.model(x, 0, 0);
  const p: Point = { x: at[0], y: at[2] };
  return { p, heading: Math.atan2(front[0] - at[0], front[2] - at[2]), lean };
}

export function stationOf(s: Spot): Station {
  if (s.kind === "coffee_machine") {
    const C = STATION.coffee;
    const at = (x: number, z: number, y = COUNTER_H): Vec3 => s.model(x, y, z);
    const grate = at(C.grate.x, C.grate.z, C.grate.y);
    return {
      hot: true,
      look: s.look,
      home: { p: s.stand, heading: s.look },
      turn: { p: s.stand, heading: s.poseLook },
      work: along(s, C.mid, C.lean),
      low: { p: s.stand, heading: s.look, lean: C.lean },
      workL: { p: s.stand, heading: s.look, lean: C.lean },
      workR: along(s, C.mid, C.lean),
      mid: along(s, C.mid, C.lean),
      far: along(s, C.far, C.lean),
      glass: grate,
      pick: grate,
      tapGlass: grate,
      src: at(C.rest.x, C.rest.z),
      left: at(C.left.x, C.left.z),
      side: at(C.side.x, C.side.z),
      right: at(C.right.x, C.right.z),
      spout: at(C.grate.x, C.grate.z, C.spout),
      tap: at(C.grate.x, C.grate.z, C.spout),
      button: at(C.button.x, C.button.z, C.button.y),
      wand: at(C.wand.x, C.wand.z, C.wand.y),
      ceiling: C.spout,
      away: at(C.rest.x, C.rest.z),
    };
  }
  const y = synthStation(s);
  const S = STATION.synth;
  const at = (x: number, z: number): Vec3 => s.model(x, y.floor, z);
  return {
    hot: false,
    look: s.look,
    home: y.home,
    turn: y.turn,
    work: along(s, S.work.x, S.lean, S.work.ahead),
    low: along(s, S.work.x, S.reach, S.work.ahead),
    workL: along(s, S.work.left, S.lean, S.work.ahead),
    workR: along(s, S.work.right, S.lean, S.work.ahead),
    mid: y.home,
    far: y.home,
    glass: at(S.glass.x, S.glass.z),
    pick: at(S.pick.x, S.pick.z),
    tapGlass: y.coaster,
    src: at(S.src.x, S.src.z),
    left: at(S.src.x, S.src.z),
    side: at(S.src.x, S.src.z),
    right: at(S.glass.x, S.glass.z),
    spout: y.tap,
    tap: y.tap,
    button: at(S.src.x, S.src.z),
    wand: y.tap,
    ceiling: S.ceiling,
    away: at(S.pick.x, S.pick.z),
  };
}
