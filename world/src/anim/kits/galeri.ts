import type { Vec3 } from "../../character/pose";
import { forwardOf, rightOf, type Point } from "../../layout";
import type { Frame } from "../frame";
import { cutSeconds } from "../play";
import { smooth } from "../sequence";
import { hunch, leanBody, nudge, seatHips } from "../stance";
import { DIM } from "../../character/rig";
import { GALERI_SEAT, HANG } from "./galeri-hang";
import { body, bump, CAMERA_HEADING, clamp01, num, seated, spotOf, type Seat } from "./kit";
import { goHome } from "./corridor/standing";
import { origin, plantStep, posed, sitDown, stand, towards, travel, turned } from "./corridor/common";
import type { Ctx, Info, Kit, MoveDef, Origin, Phase, Spot } from "./types";

// The gallery's pastimes (scripts/venues/galeri.mjs places their items; server/src/galeri.rs runs them):
// - galeri_view_artwork / galeri_view_own_drawing: in front of a work (a piece of the collection or one of the engram's own
//   drawings), hands behind the back, a long look, then two slow steps in to read its label, and back;
// - galeri_view_sculpture: a slow walk all the way round a sculpture on its pad, stopping at each quarter to look;
// - galeri_sit_bench: sitting on a hall bench, looking along the wall of works in front of it;
// - galeri_sit_pool: sitting on a stone seat at the pool's edge, back to the water, looking out over the garden.
// Every move starts and ends at its copy's stand (or seat), so a chain of them walks between copies and never snaps.

export const VIEW = {
  enter: 0.8,
  loop: 14,
  exit: 0.8,
  // In front of the label: how far from the wall the engram stands to read it, how far short of the label's centre.
  near: 0.62,
  short: 0.14,
  turn: 0.24,
  // The timeline of one loop: standing back three-quarter to the camera, taking in the work and the room; turning to
  // face the work; a long look; two slow steps in to the label, reading it; back out to the viewing place; turning
  // back three-quarter to the camera. The facing part (face..back) is the move's reasoned phase with its back to the
  // camera (tests/anim/face-phases.ts): a work on a far wall can only be looked at facing that wall.
  face: [2.0, 2.8] as const,
  look: [2.8, 4.2] as const,
  in: [4.2, 5.6] as const,
  read: [5.6, 7.6] as const,
  out: [7.6, 9.0] as const,
  back: [9.0, 9.8] as const,
  lean: 0.32,
  tilt: 0.18,
  lookW: 0.85,
};

// While the engram faces the work (and its label): the part of the loop it stands with its back to the camera.
export function facingWork(t: number): boolean {
  return t >= VIEW.face[0] && t < VIEW.back[1];
}

export const ROUND = {
  enter: 0.6,
  loop: 20,
  // A cut walks back round the ring to the stand at an easy pace (at worst half the ring, 3.8 m), so the exit is
  // played whole even when cut (walkOut): the server reads it the same way (server/src/body/life.rs exit_of).
  exit: 3.4,
  radius: 1.2,
  // Four quarter turns of the ring, each 1.9 m in 3.2 s (0.6 m/s on average, an unhurried gallery pace), with a
  // pause at each quarter to look.
  arcs: [
    [1.0, 4.2],
    [5.6, 8.8],
    [10.2, 13.4],
    [14.8, 18.0],
  ] as const,
  lookY: 1.25,
};

export const BENCH_SIT = { enter: 2.0, loop: 12, exit: 2.0, front: 0.46, feet: 0.46, z: 0.14, lean: 0.4, lookY: 1.55, turn: (36 * Math.PI) / 180 };
// The bench's part of the loop looking along the wall in front, its back to the camera (tests/anim/face-phases.ts).
export const BENCH_WALL: [number, number] = [1.6, 10.0];
export const POOL_SIT = { enter: 2.0, loop: 12, exit: 2.0, front: 0.36, feet: 0.48, z: 0.03, lookY: 1.1 };
// How far above a seat's top the seated body's seat height is: the thighs rest just into its surface.
export const SEAT_SINK = 0.023;

const BEHIND = { side: 0.06, up: 0.98, back: -0.17, elbow: [1, -0.5, -0.9] as Vec3 };

function behindBack(f: Frame, w = 1): Frame {
  const B = BEHIND;
  f.hands.L = { p: body(f, [B.side, B.up, B.back]), w, elbow: [B.elbow[0], B.elbow[1], B.elbow[2]], wrist: [0.3, 0, -0.4] };
  f.hands.R = { p: body(f, [-B.side, B.up, B.back]), w, elbow: [-B.elbow[0], B.elbow[1], B.elbow[2]], wrist: [0.3, 0, 0.4] };
  return f;
}

function exitSpan(exit: number, info: Info): number {
  return info.cut ? cutSeconds({ exit }) : exit;
}

// ---- a work on the wall ---------------------------------------------------------------------------------------

// The label of a work, in its model's frame: beside the frame on the viewer's right, on the panel's face.
export function labelOf(s: Spot): Vec3 {
  const L = HANG.label;
  return s.model(s.place.w / 2 + L.gap + L.w / 2, L.y, -s.place.d / 2 + HANG.panel.t);
}

export function workCentre(s: Spot): Vec3 {
  return s.model(0, HANG.centre, -s.place.d / 2 + HANG.panel.t);
}

// Where the engram stands to read the label: in front of it, a little short of its centre, turned toward it.
export function readingSpot(s: Spot): Origin {
  const home = stand(s);
  const l = labelOf(s);
  const wallward = forwardOf(home.heading);
  const right = rightOf(home.heading);
  const c = workCentre(s);
  // Distance from the wall along the facing direction: the stand is VIEW.near from the wall's face at the label.
  const along = (l[0] - home.x) * wallward.x + (l[2] - home.y) * wallward.y - VIEW.near;
  const side = (l[0] - c[0]) * right.x + (l[2] - c[2]) * right.y - VIEW.short;
  const at: Point = { x: home.x + wallward.x * along + right.x * side, y: home.y + wallward.y * along + right.y * side };
  // Turned a little to its right, toward the label (a heading grows to the left).
  return origin(at.x, at.y, home.heading - VIEW.turn);
}

function viewLoop(s: Spot, t: number): Frame {
  const V = VIEW;
  const home = stand(s);
  const aside = turned(home);
  const near = readingSpot(s);
  let f: Frame;
  if (t < V.face[0]) f = posed(aside, t);
  else if (t < V.face[1]) f = plantStep(posed(aside, t), posed(home, t), (t - V.face[0]) / (V.face[1] - V.face[0]));
  else if (t < V.in[0]) f = posed(home, t);
  else if (t < V.in[1]) f = travel(home, near, (t - V.in[0]) / (V.in[1] - V.in[0]), t, [], V.in[1] - V.in[0]);
  else if (t < V.out[0]) f = posed(near, t);
  else if (t < V.out[1]) f = travel(near, home, (t - V.out[0]) / (V.out[1] - V.out[0]), t, [], V.out[1] - V.out[0]);
  else if (t < V.back[0]) f = posed(home, t);
  else if (t < V.back[1]) f = plantStep(posed(home, t), posed(aside, t), (t - V.back[0]) / (V.back[1] - V.back[0]));
  else f = posed(aside, t);
  const lean = bump(t, V.read[0], V.read[1], 1.6);
  if (lean > 0) {
    f.body = leanBody(f.body, V.lean * lean);
    nudge(f.body, "head", 0.12 * lean);
  }
  behindBack(f);
  const tilt = num(t, [
    [0, 0],
    [V.look[0], 0],
    [V.look[0] + 0.8, V.tilt],
    [V.look[1], V.tilt * 0.4],
    [V.read[1], 0],
    [V.out[1], -V.tilt * 0.6],
    [V.back[1], 0],
    [V.loop, 0],
  ]);
  nudge(f.body, "head", 0, 0, tilt);
  nudge(f.body, "neck", 0, 0, tilt * 0.35);
  const reading = bump(t, V.in[1] - 0.3, V.out[0] + 0.3, V.read[1] - V.read[0]);
  const target = reading > 0.5 ? labelOf(s) : workCentre(s);
  // Standing aside, the look is softer: the work in the corner of the eye, the face toward the room.
  const w = facingWork(t) ? V.lookW : V.lookW * 0.45;
  f.look = { p: target, w };
  return f;
}

function viewMove(id: string, item: string): MoveDef {
  const V = VIEW;
  return {
    id,
    group: "idle_time",
    item,
    held: null,
    enter: V.enter,
    loop: V.loop,
    exit: V.exit,
    facing: "item",
    face: 1,
    frame: (ctx: Ctx, phase: Phase, t: number, info: Info) => {
      const s = spotOf(ctx);
      if (phase === "loop") return viewLoop(s, t);
      const work = viewLoop(s, 0);
      if (phase === "enter") return plantStep(posed(stand(s), t), work, V.enter > 0 ? t / V.enter : 1);
      return goHome(stand(s), info.from ?? work, V.exit > 0 ? t / V.exit : 1, t, exitSpan(V.exit, info));
    },
  };
}

export const painting = viewMove("galeri_view_artwork", "galeri_artwork");
export const drawing = viewMove("galeri_view_own_drawing", "galeri_drawing");

// ---- round a sculpture ----------------------------------------------------------------------------------------

function centreOf(s: Spot): Point {
  return { x: s.lookAt.x, y: s.lookAt.y };
}

function angleAt(c: Point, p: Point): number {
  return Math.atan2(p.y - c.y, p.x - c.x);
}

function ringPoint(c: Point, a: number): Point {
  return { x: c.x + Math.cos(a) * ROUND.radius, y: c.y + Math.sin(a) * ROUND.radius };
}

function facingCentre(c: Point, a: number): Origin {
  const p = ringPoint(c, a);
  return origin(p.x, p.y, towards(p, c));
}

// The angle on the ring at time t of the loop: a quarter turn in each walk, held in each pause. The walk turns
// counter-clockwise seen from above (toward the camera's side first from the south stand).
export function ringAngle(s: Spot, t: number): number {
  const c = centreOf(s);
  const a0 = angleAt(c, s.stand);
  let quarters = 0;
  for (const [a, b] of ROUND.arcs) {
    if (t >= b) quarters += 1;
    else if (t > a) quarters += smooth((t - a) / (b - a));
  }
  return a0 - (quarters * Math.PI) / 2;
}

function arcVia(c: Point, from: number, to: number): Point[] {
  const n = 10;
  const out: Point[] = [];
  for (let i = 1; i < n; i++) out.push(ringPoint(c, from + ((to - from) * i) / n));
  return out;
}

function roundLoop(s: Spot, t: number): Frame {
  const c = centreOf(s);
  const a0 = angleAt(c, s.stand);
  let f: Frame | null = null;
  let quarters = 0;
  for (const [a, b] of ROUND.arcs) {
    if (t >= a && t < b) {
      const from = a0 - (quarters * Math.PI) / 2;
      const to = from - Math.PI / 2;
      f = travel(facingCentre(c, from), facingCentre(c, to), (t - a) / (b - a), t, arcVia(c, from, to), b - a, true);
      break;
    }
    if (t >= b) quarters += 1;
  }
  if (!f) f = posed(facingCentre(c, a0 - (quarters * Math.PI) / 2), t);
  // Hands clasped behind the back at each pause, loose while walking.
  const pause = ROUND.arcs.reduce((w, [a, b], i) => {
    const next = ROUND.arcs[i + 1]?.[0] ?? ROUND.loop + ROUND.arcs[0][0];
    return Math.max(w, bump(t, b - 0.1, next + 0.1, next - b - 0.5), i === 0 ? bump(t, -1, a + 0.1, a + 0.5) : 0);
  }, 0);
  if (pause > 0) behindBack(f, pause);
  const tilt = num(t, [
    [0, 0],
    [4.6, 0.14],
    [9.4, -0.12],
    [14.0, 0.1],
    [ROUND.loop, 0],
  ]);
  nudge(f.body, "head", 0, 0, tilt);
  f.look = { p: [c.x, ROUND.lookY + 0.2 * bump(t, 8.8, 10.2, 0.8), c.y], w: 0.85 };
  return f;
}

function roundExit(s: Spot, t: number, info: Info): Frame {
  const c = centreOf(s);
  const home = stand(s);
  const span = ROUND.exit;
  const from = info.from ?? roundLoop(s, 0);
  const k = t / span;
  const secs = exitSpan(span, info);
  const st = info.stopped;
  const a0 = angleAt(c, s.stand);
  const cur = st && st.phase === "loop" ? ringAngle(s, st.t) : a0;
  // The short way back round the ring to the stand, never through the plinth.
  let d = cur - a0;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  if (Math.abs(d) < 0.25) return goHome(home, from, k, t, secs);
  return goHome(home, from, k, t, secs, arcVia(c, cur, cur - d));
}

export const sculpture: MoveDef = {
  id: "galeri_view_sculpture",
  group: "idle_time",
  item: "galeri_sculpture",
  held: null,
  enter: ROUND.enter,
  loop: ROUND.loop,
  exit: ROUND.exit,
  walkOut: true,
  facing: "free",
  frame: (ctx, phase, t, info) => {
    const s = spotOf(ctx);
    if (phase === "loop") return roundLoop(s, t);
    if (phase === "enter") return plantStep(posed(stand(s), t), roundLoop(s, 0), t / ROUND.enter);
    return roundExit(s, t, info);
  },
};

// ---- seats ----------------------------------------------------------------------------------------------------

type SitSpans = { enter: number; loop: number; exit: number; front: number; feet: number; z: number; turn?: number };

// The seat: on the copy's pose, facing its pose look, turned toward the camera by `turn` when that look is turned away
// from it (a backless bench lets the sitter sit three-quarter, as the house's benches do).
function seatOf(s: Spot, top: number, S: SitSpans & { turn?: number }): Seat {
  const away = Math.atan2(Math.sin(CAMERA_HEADING - s.poseLook), Math.cos(CAMERA_HEADING - s.poseLook));
  const heading = S.turn && Math.abs(away) > Math.PI / 2 ? s.poseLook + Math.sign(away) * S.turn : s.poseLook;
  const f = forwardOf(heading);
  return { x: s.pose.x + f.x * S.z, y: s.pose.y + f.y * S.z, heading, height: top + SEAT_SINK, feet: S.feet };
}

function sitMove(id: string, item: string, top: number, S: SitSpans, loop: (s: Spot, f: Frame, t: number, seat: Seat) => Frame, allow: MoveDef["allow"]): MoveDef {
  return {
    id,
    group: "idle_time",
    item,
    held: null,
    enter: S.enter,
    loop: S.loop,
    exit: S.exit,
    facing: "item",
    allow,
    frame: (ctx, phase, t) => {
      const s = spotOf(ctx);
      const seat = seatOf(s, top, S);
      if (phase === "loop") return loop(s, seated(seat, t), t, seat);
      const st = posed(stand(s), t);
      const k = clamp01(phase === "enter" ? (S.enter > 0 ? t / S.enter : 1) : 1 - (S.exit > 0 ? t / S.exit : 1));
      return sitDown(st, seat, S.front, k, t);
    },
  };
}

// Looking along the wall: sitting three-quarter to the camera, taking in the room; then along the wall in front from
// its left to its right, a lean forward onto the knees in the middle of it; then back to the room.
function benchLoop(s: Spot, f: Frame, t: number, seat: Seat): Frame {
  const B = BENCH_SIT;
  const [w0, w1] = BENCH_WALL;
  const sweep = num(t, [
    [0, 2.4],
    [w0 + 0.4, 2.4],
    [w0 + 1.6, -2.2],
    [w0 + 2.8, -2.2],
    [w0 + 4.0, 0],
    [w1 - 2.4, 2.4],
    [w1 - 0.4, 2.4],
    [B.loop, 2.4],
  ]);
  const lean = bump(t, w0 + 2.6, w1 - 1.2, 1.6);
  if (lean > 0) {
    f.body = hunch(f.body, B.lean * lean);
    const knee = seatHips(seat.height) + DIM.hipHeight + 0.06;
    for (const [side, sx] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      const h = f.hands[side];
      if (!h) continue;
      const to: Vec3 = body(f, [sx * 0.05, knee + 0.02, 0.32]);
      h.p = [h.p[0] + (to[0] - h.p[0]) * lean, h.p[1] + (to[1] - h.p[1]) * lean, h.p[2] + (to[2] - h.p[2]) * lean];
    }
  }
  // The wall's works lie ahead of the bench's own look; the room (the glass, the terrace beyond) lies toward the camera.
  const wall = s.front(sweep, B.lookY, 4.0);
  const cam = forwardOf(CAMERA_HEADING);
  const room: Vec3 = [f.x + cam.x * 3, 1.3, f.y + cam.y * 3];
  // Turned to the wall only inside the wall's phase: the head comes round in its first and last 0.4 s.
  const k = bump(t, w0, w1, w1 - w0 - 0.8);
  f.look = { p: [room[0] + (wall[0] - room[0]) * k, room[1] + (wall[1] - room[1]) * k, room[2] + (wall[2] - room[2]) * k], w: 0.8 + 0.2 * (1 - k) };
  return f;
}

// Looking out over the garden: slowly from one side to the other, a long breath, the head lifted to the trees.
function poolLoop(s: Spot, f: Frame, t: number): Frame {
  const P = POOL_SIT;
  // Sideways along the garden, mostly toward the camera's side (to the sitter's left, the gate's way).
  const sweep = num(t, [
    [0, -0.6],
    [2.0, -3.4],
    [4.2, -3.4],
    [6.4, -1.2],
    [8.0, 0.2],
    [10.2, 0.2],
    [P.loop, -0.6],
  ]);
  const up = 0.6 * bump(t, 6.0, 9.6, 2.0);
  const breath = bump(t, 0.6, 3.2, 0.8);
  nudge(f.body, "chest", -0.05 * breath);
  nudge(f.body, "head", -0.06 * breath);
  f.look = { p: s.front(sweep, P.lookY + up, 6.0), w: 0.75 };
  return f;
}

const BENCH_ALLOW = [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^bench\.(cushion|frame)$/ }];
const POOL_ALLOW = [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^seat\.(top|block)$/ }];

export const bench = sitMove("galeri_sit_bench", "galeri_bench", GALERI_SEAT.bench + 0.006, BENCH_SIT, benchLoop, BENCH_ALLOW);
export const pool = sitMove("galeri_sit_pool", "galeri_pool_seat", GALERI_SEAT.pool, POOL_SIT, poolLoop, POOL_ALLOW);

export const GALERI_MOVES: MoveDef[] = [painting, drawing, sculpture, bench, pool];

export const KITS: Kit[] = [
  { kind: "galeri_artwork", moves: [painting] },
  { kind: "galeri_view_own_drawing", moves: [drawing] },
  { kind: "galeri_view_sculpture", moves: [sculpture] },
  { kind: "galeri_sit_bench", moves: [bench] },
  { kind: "galeri_pool_seat", moves: [pool] },
];

export function ringStart(s: Spot): number {
  return angleAt(centreOf(s), s.stand);
}

