import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { HAIR_STYLES, lookFor, proportionsFor, type BodyType, type Build } from "../../../character/outfit";
import { buildRig, hairShape, JOINTS } from "../../../character/rig";
import { KAMP_DIMS } from "../../../station/kamp/dims";
import { hammockBed, hammockRest } from "../../../station/kamp/models";
import { blend, rootMatrix, toRoot, toWorld, type Frame, type Solved } from "../../frame";
import { fk } from "../../ik";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { clamp01, lerp3, seated, sitPhase, spotOf, standing, type Seat } from "../kit";
import { lying, reachTo } from "../private/util";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { geoBox } from "../../../scene/geometry";

// Lying in the hammock between the two birches (the owner's decision of 29 Dec): from the hammock's stand the engram
// sits onto the middle of the bed from its near side, swings its legs in and lies back along it, head to the east end;
// it lies there swinging gently; then it sits up, swings its legs out and stands. The bed (`kamp_hammock.bed`) takes
// the body: its kit fx lays every slat at the lower of its resting curve and the body's underside (less a finger's
// clearance), so the cloth follows the body and never cuts into it; and the whole bed swings about the line between
// the two ties, the body riding along.

export const HAMMOCK_MOVE = "kamp_hammock";

const H = KAMP_DIMS.hammock;

export const HAMMOCK = {
  sit: 2.6,
  lie: 3.0,
  settle: 0.6,
  hold: 0.4,
  loop: 8.4,
  // Where it sits (model z, toward its stand) and where its hips lie (model x, the head toward +x).
  seatZ: 0.2,
  hipsX: 0.06,
  // The bed under someone sitting or lying: its cloth top this far under the seat.
  seatDrop: 0.08,
  surface: 0.5,
  // The banana a body lies in: the torso up, the legs up, the knees a little bent.
  torso: 0.2,
  legs: 0.46,
  knees: 0.22,
  // The swing: its amplitude (rad) about the ties' line and its period (s); it fades out over `calm` when it stops.
  sway: 0.045,
  period: 4.2,
  calm: 1.2,
  // The cloth's clearance under the body.
  clear: 0.012,
  // How steeply the cloth comes back up beside a body (rise per metre).
  ease: 0.6,
  // Long hair and a ponytail lain on are pressed flat under the head and shoulders (their fold pushed this far toward
  // the body, as on the lawn: park/calm-pose.ts LIE.hair); the cloth follows the body's own boxes, not the hair's. A
  // backpack lain on is pressed flat against the back (chest-layers.ts PACK).
  hair: 0.1,
  swing: 0.3,
};

const M = HAMMOCK;

// The hammock's frame: model points to the world, and the headings along it and across it.
type Geo = { s: Spot; at(x: number, y: number, z: number): Vec3; along: number; out: number };

function geoOf(s: Spot): Geo {
  const o = s.model(0, 0, 0);
  const x = s.model(1, 0, 0);
  const z = s.model(0, 0, 1);
  return { s, at: (a, b, c) => s.model(a, b, c), along: Math.atan2(x[0] - o[0], x[2] - o[2]), out: Math.atan2(z[0] - o[0], z[2] - o[2]) };
}

// The swing angle (rad) at a play's time: none while getting in, the gentle swing in the loop, dying away from where
// it was when the play left the loop.
export function swayAt(phase: Phase | "idle", t: number, stopped: { phase: Phase; t: number } | null): number {
  const wave = (tt: number) => M.sway * Math.sin((tt / M.period) * Math.PI * 2);
  if (phase === "loop") return wave(t);
  if (phase === "exit" && stopped?.phase === "loop") return wave(stopped.t) * (1 - smooth(clamp01(t / M.calm)));
  return 0;
}

// The body's sideways ride with the swing: the point under the hips moves as the bed turns about the ties.
function ride(_g: Geo, a: number, height: number): Vec3 {
  const dy = height - H.tie;
  return [0, dy * Math.cos(a) - dy, dy * Math.sin(a)];
}

function seatOf(g: Geo): Seat {
  const p = g.at(0, 0, M.seatZ);
  return { x: p[0], y: p[2], heading: g.out, height: M.surface };
}

function sittingDown(g: Geo, k: number, t: number): Frame {
  const s = g.s;
  return sitPhase(standing(s.stand.x, s.stand.y, s.look, t), seatOf(g), k, t, true);
}

function seatedOnEdge(g: Geo, t: number): Frame {
  const f = seated(seatOf(g), t);
  return f;
}

// Lying back along the bed, head to +x, hips over the middle: the torso and legs raised into the bed's curve.
export function lyingIn(g: Geo, t: number, a = 0): Frame {
  const r = ride(g, a, M.surface + 0.13);
  const p = g.at(M.hipsX + r[0], 0, r[2]);
  const f = lying(p[0], p[2], g.along + Math.PI, M.surface, t);
  f.body.joints.hips = [-Math.PI / 2 + M.torso, 0, 0];
  f.body.hips = [f.body.hips[0], f.body.hips[1] + r[1], f.body.hips[2]];
  nudge(f.body, "thigh.L", -M.legs, 0, 0.03);
  nudge(f.body, "thigh.R", -M.legs, 0, -0.03);
  nudge(f.body, "shin.L", M.knees);
  nudge(f.body, "shin.R", M.knees);
  nudge(f.body, "neck", 0.18);
  nudge(f.body, "head", 0.08);
  f.body.drape = { "hair:long:press": M.hair, "hair:ponytail:press": M.hair, "pack:press": 1 };
  // The hands rest together on the belly.
  const y = M.surface + 0.13 + r[1];
  for (const [side, k] of [
    ["L", 1],
    ["R", -1],
  ] as const)
    reachTo(f, side, toWorld(f, [k * 0.07, y + 0.13, -0.2]), 1, { elbow: [k * 0.9, -0.3, 0.2], wrist: [0, 0, 0] });
  f.lids = 0.35;
  return f;
}

// From sitting on the bed's edge to lying in it: the turn along the bed, the hips sliding to the middle, the legs
// swung in over the edge on an arc.
function lyingDown(g: Geo, t: number, k: number): Frame {
  const a = seatedOnEdge(g, t);
  const b = lyingIn(g, t);
  const q = smooth(clamp01(k));
  const f = blend(a, b, q);
  const legs = smooth(clamp01((k - 0.15) / 0.75));
  const sk = fk(b.body);
  for (const side of ["L", "R"] as const) {
    const fa = a.feet[side]!;
    const m = sk[`foot.${side}`].elements;
    const end = toRoot(f, toWorld(b, [m[12], m[13], m[14]]));
    const p = lerp3(fa.p, end, legs);
    p[1] += M.swing * Math.sin(Math.PI * legs);
    f.feet[side] = { p, knee: lerp3(fa.knee ?? [0, 0.3, 1], [0, 0.2, 1], legs) };
  }
  if (q >= 1) f.feet = {};
  return f;
}

// A stage along the way in: 0 standing at the stand, SIT seated on the edge, SIT+LIE lying.
function stageFrame(g: Geo, s: number, t: number): Frame {
  if (s <= M.sit) return sittingDown(g, s / M.sit, t);
  if (s < M.sit + M.lie) return lyingDown(g, t, (s - M.sit) / M.lie);
  return lyingIn(g, t);
}

const IN = M.sit + M.lie;

function enterStage(t: number): number {
  return Math.min(IN, t);
}

// How far in the play was when it was stopped (the exit goes back out from there).
function stoppedStage(stopped: { phase: Phase; t: number } | null): number {
  if (!stopped || stopped.phase !== "enter") return IN;
  return enterStage(stopped.t);
}

function hammockFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(spotOf(ctx));
  if (phase === "loop") return lyingIn(g, t, swayAt("loop", t, null));
  if (phase === "enter") return stageFrame(g, enterStage(t), t);
  const from = stoppedStage(info.stopped);
  const s = Math.max(0, from - t * (IN / (M.sit + M.lie)));
  const a = swayAt("exit", t, info.stopped);
  if (s >= IN) return lyingIn(g, t, a);
  return stageFrame(g, s, t);
}

export const HAMMOCK_MOVES: MoveDef[] = [
  {
    id: HAMMOCK_MOVE,
    group: "idle_time",
    item: "kamp_hammock",
    held: null,
    enter: M.sit + M.lie + M.settle,
    loop: M.loop,
    exit: M.sit + M.lie + M.hold,
    walkOut: true,
    facing: "free",
    exitBlend: 0.02,
    frame: hammockFrame,
  },
];

// ---- the bed under the body --------------------------------------------------------------------------------------

// The body's parts as boxes in their own joints' frames: the union of the male and the female rig's meshes (hair
// included) with a centimetre to spare, measured from the rigs. The bed is laid under every corner, edge middle and
// face middle of these boxes, so the cloth never cuts into a body of either build.
export const PARTS: Parts = {
  hips: [-0.174, -0.105, -0.116, 0.174, 0.105, 0.121],
  spine: [-0.166, -0.04, -0.095, 0.166, 0.2, 0.106],
  chest: [-0.18, -0.055, -0.11, 0.18, 0.29, 0.117],
  neck: [-0.055, -0.04, -0.055, 0.055, 0.08, 0.055],
  head: [-0.178, -0.199, -0.184, 0.178, 0.306, 0.169],
  "upperArm.L": [-0.065, -0.265, -0.065, 0.065, 0.045, 0.065],
  "upperArm.R": [-0.065, -0.265, -0.065, 0.065, 0.045, 0.065],
  "forearm.L": [-0.058, -0.23, -0.059, 0.058, 0.055, 0.059],
  "forearm.R": [-0.058, -0.23, -0.059, 0.058, 0.055, 0.059],
  "hand.L": [-0.058, -0.105, -0.033, 0.049, 0.005, 0.049],
  "hand.R": [-0.049, -0.105, -0.033, 0.058, 0.005, 0.049],
  "thigh.L": [-0.084, -0.43, -0.085, 0.084, 0.01, 0.085],
  "thigh.R": [-0.084, -0.43, -0.085, 0.084, 0.01, 0.085],
  "shin.L": [-0.075, -0.405, -0.075, 0.075, 0.062, 0.079],
  "shin.R": [-0.075, -0.405, -0.075, 0.075, 0.062, 0.079],
  "foot.L": [-0.068, -0.072, -0.084, 0.068, 0.02, 0.176],
  "foot.R": [-0.068, -0.072, -0.084, 0.068, 0.02, 0.176],
};

const GRID = [0, 0.5, 1];
const ALONG = [0, 0.25, 0.5, 0.75, 1];

// The sample points of a part box, as fractions of it: three across, five along the bone, three through.
export const GRIDS: [number, number, number][] = GRID.flatMap((u) => ALONG.flatMap((v) => GRID.map((w) => [u, v, w] as [number, number, number])));

// Points on the body's underside in the bed's own frame: every part box's grid points (the bed takes the lowest).
export type Parts = Record<string, [number, number, number, number, number, number]>;

// One body's parts as boxes in their joints' frames, measured once from its own rig (its build and clothes as the
// screen draws it) with half a centimetre to spare: the bed is laid under the body actually in it, so a smaller body is
// not left floating over a bed shaped for a bigger one. The head takes in every hair style's own slabs too (a ponytail's
// tie stands 6 cm out behind short hair, deeper than any hat's brim): the bed gives under the head whatever is on it.
const MEASURED = new Map<string, Parts>();
export const OWN_SPARE = 0.005;

function measure(rig: ReturnType<typeof buildRig>, boxes: Map<string, THREE.Box3>): void {
  rig.root.updateMatrixWorld(true);
  const joints = new Set<string>(JOINTS);
  rig.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let j: THREE.Object3D | null = mesh;
    while (j && !joints.has(j.name)) j = j.parent;
    if (!j) return;
    mesh.geometry.computeBoundingBox();
    const b = geoBox(mesh.geometry).clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(j.matrixWorld.clone().invert(), mesh.matrixWorld));
    boxes.set(j.name, (boxes.get(j.name) ?? b.clone()).union(b));
  });
  rig.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
  });
}

export function partsFor(body: BodyType | undefined, build?: Build): Parts {
  if (!body) return PARTS;
  const key = `${body}|${build ?? "medium"}`;
  const known = MEASURED.get(key);
  if (known) return known;
  const boxes = new Map<string, THREE.Box3>();
  measure(buildRig(lookFor(body, undefined, build)), boxes);
  const head = boxes.get("head");
  const B = proportionsFor(body, build);
  for (const style of HAIR_STYLES) {
    const h = hairShape(style, B);
    for (const [x0, y0, z0, x1, y1, z1] of [...h.shell, ...h.drape]) head?.union(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  }
  const out: Parts = {};
  for (const j of Object.keys(PARTS)) {
    const b = boxes.get(j);
    const e = OWN_SPARE;
    out[j] = b ? [b.min.x - e, b.min.y - e, b.min.z - e, b.max.x + e, b.max.y + e, b.max.z + e] : PARTS[j];
  }
  MEASURED.set(key, out);
  return out;
}

export function bodyPoints(solved: Pick<Solved, "x" | "y" | "heading" | "rootY" | "skeleton">, toBed: THREE.Matrix4, parts: Parts = PARTS): THREE.Vector3[] {
  const root = rootMatrix(solved.x, solved.y, solved.heading, solved.rootY);
  const out: THREE.Vector3[] = [];
  const half = H.width / 2 + 0.06;
  for (const [j, b] of Object.entries(parts)) {
    const m = new THREE.Matrix4().multiplyMatrices(toBed, root).multiply(solved.skeleton[j as keyof Solved["skeleton"]]);
    for (const [u, v, w] of GRIDS) {
      const p = new THREE.Vector3(b[0] + (b[3] - b[0]) * u, b[1] + (b[4] - b[1]) * v, b[2] + (b[5] - b[2]) * w).applyMatrix4(m);
      if (Math.abs(p.z) <= half) out.push(p);
    }
  }
  return out;
}

// The bed's shape: its resting curve, pressed down under the body (and eased back up either side of it, as cloth does).
const SLAT = KAMP_DIMS.hammock.bed / KAMP_DIMS.hammock.slats + 0.005;

export function bedUnder(points: THREE.Vector3[] | null): (x: number) => number {
  if (!points?.length) return hammockRest;
  return (x: number) => {
    let y = hammockRest(x);
    // A slat is straight between its two ends: each end sits under every point over the slat beside it.
    for (const p of points) y = Math.min(y, p.y - M.clear + M.ease * Math.max(0, Math.abs(x - p.x) - SLAT));
    return y;
  };
}

// The hammock's fx: the bed swings with the play and lies under the body.
export function hammockFx(live: Live) {
  const bed = live.part("kamp_hammock.bed");
  const shape = live.part("kamp_hammock.bed.shape");
  const span = live.place.w - H.trunk - 0.08;
  let shaped = false;
  return (st: FxState) => {
    if (!bed || !shape) return;
    const used = st.move === HAMMOCK_MOVE && st.phase !== "idle";
    bed.rotation.x = used ? swayAt(st.phase, st.t, st.stopped) : 0;
    if (!used || !st.actor) {
      if (shaped) hammockBed(shape, span);
      shaped = false;
      return;
    }
    live.root.updateMatrixWorld(true);
    const toBed = shape.matrixWorld.clone().invert();
    hammockBed(shape, span, bedUnder(bodyPoints(st.actor, toBed, partsFor(st.body, st.build))));
    shaped = true;
  };
}
