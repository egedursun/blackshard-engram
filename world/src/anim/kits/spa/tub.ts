import { TUB } from "../../../items/spa/dims";
import type { Frame } from "../../frame";
import { nudge } from "../../stance";
import type { Seat } from "../kit";
import { reachTo } from "../private/util";
import type { MoveDef, Spot } from "../types";
import { cabinFrame, routeSpan, type Cabin, type Way } from "./cabins";
import { dirOf, keyed, NORTH, pt, SOUTH } from "./common";

export const TUB_STEP = 1.0;
export const TUB_BEATS = { back: [4, 9] as [number, number], loop: 14 };

const RIM = TUB.rim + 0.045;
const SE = Math.PI / 4;

function tubWays(s: Spot): Way[] {
  const [sx0, sx1] = TUB.step.x;
  const cx = (sx0 + sx1) / 2;
  const wall = TUB.shell.z[0] + TUB.coping / 2;
  return [
    { p: s.stand, y: 0 },
    { p: pt(s, cx, (TUB.step.z[0] + TUB.step.z[1]) / 2), y: TUB.step.h },
    { p: pt(s, cx, wall), y: RIM },
    { p: pt(s, cx, TUB.shell.z[0] + TUB.coping + 0.02 + TUB.ledge.d / 2), y: TUB.ledge.h },
    { p: pt(s, cx + 0.12, -0.08), y: TUB.base },
  ];
}

function tubSeat(s: Spot): Seat {
  const p = pt(s, TUB.seat.x, TUB.seat.z);
  return { x: p.x, y: p.y, heading: dirOf(s, SE), height: TUB.ledge.h - TUB.base };
}

function tubPose(s: Spot, t: number, f: Frame): Frame {
  const back = keyed(t, [
    [TUB_BEATS.back[0], 0],
    [TUB_BEATS.back[0] + 1.4, 1],
    [TUB_BEATS.back[1] - 1.4, 1],
    [TUB_BEATS.back[1], 0],
  ]);
  nudge(f.body, "hips", -0.22);
  nudge(f.body, "neck", -0.05 - 0.12 * back);
  nudge(f.body, "head", -0.04 * back);
  const north = s.model(-0.22, RIM + 0.02, TUB.shell.z[0] + TUB.coping / 2);
  const west = s.model(TUB.shell.x[0] + TUB.coping / 2, RIM + 0.02, -0.12);
  reachTo(f, "L", north, 1, { elbow: [1, 0.1, -0.5] });
  reachTo(f, "R", west, 1, { elbow: [-1, 0.1, -0.5] });
  const breath = Math.sin((t / 4.6) * Math.PI * 2);
  nudge(f.body, "chest", -0.015 * breath);
  return f;
}

const TUB_CABIN: Cabin = { ways: tubWays, seat: tubSeat, pose: tubPose, into: SOUTH, out: NORTH, step: TUB_STEP };

export const jacuzzi: MoveDef = {
  id: "jacuzzi",
  group: "idle_time",
  item: TUB.item,
  held: null,
  ...routeSpan(TUB_CABIN, 5),
  loop: TUB_BEATS.loop,
  facing: "free",
  walkOut: true,
  exitBlend: 0.12,
  allow: [
    { body: /^(foot|shin|thigh)\.[LR]$/, part: /^tub\.(step|coping|wall|lining|ledge|floor|slat|jet)$/ },
    { body: /^(hips|spine|chest|upperArm\.[LR]|forearm\.[LR]|hand\.[LR])$/, part: /^tub\.(coping|lining|ledge|wall|jet)$/ },
  ],
  frame: cabinFrame(TUB_CABIN),
};
