import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import type { Grip } from "../../src/anim/face";
import { FACE_WASH, GRIPS as BASIN_GRIPS, JARS, TOOLS, beatSpans } from "../../src/anim/kits/care/basin";
import { GRIPS as VANITY_GRIPS, MAKEUP, POLISH } from "../../src/anim/kits/care/vanity";
import { move } from "../../src/anim/moves";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, proportionsFor, type BodyType } from "../../src/character/outfit";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { spot } from "../../src/anim/spots";
import { PALM } from "../../src/anim/ik";
import { FPS, bodiesFor, itemsFor, runFor } from "./harness";

const SKIN = 0.025;
const HAIR = { out: 0.05, in: 0.012 };
const AIR = { near: 0.05, far: 0.3, aim: 35 };
const PALM_FACE = 0.06;
const GRIPPED = 0.07;
const FINGERS = 0.045;
const D = 180 / Math.PI;

type Kind = "skin" | "hair" | "air" | "palm" | "hand";
type Case = { id: string; prop: string | null; grip: Grip | null; kind: Kind; windows: [number, number][]; side?: "L" | "R" };

const tool = (id: string) => TOOLS.find((t) => t.id === id)!;
const inner = (w: [number, number], a: number, b: number): [number, number] => [w[0] + (w[1] - w[0]) * a, w[0] + (w[1] - w[0]) * b];
const pick = (spans: [number, number][], idx: number[], a = 0.05, b = 0.95) => idx.map((i) => inner(spans[i], a, b));

const shave = beatSpans(tool("shave").beats);
const trim = beatSpans(tool("beard_trim").beats);
const combs = beatSpans(tool("hair_comb").beats);
const dry = beatSpans(tool("hair_dry").beats);
const dabs = (id: string) => {
  const m = JARS.find((j) => j.id === id)!;
  const spans = beatSpans(m.dabs);
  return spans.filter((_, i) => m.dabs[i].at).map((s) => inner(s, 0.35, 0.95));
};
const span = (marks: number[], i: number, a = 0.35, b = 0.95): [number, number] => inner([marks[i], marks[i + 1]], a, b);

const CASES: Case[] = [
  { id: "face_wash", prop: null, grip: null, kind: "palm", side: "R", windows: [span(FACE_WASH.loopMarks, 2, 0.1, 0.9), span(FACE_WASH.loopMarks, 6, 0.1, 0.9)] },
  { id: "face_wash", prop: null, grip: null, kind: "palm", side: "L", windows: [span(FACE_WASH.loopMarks, 2, 0.1, 0.9), span(FACE_WASH.loopMarks, 6, 0.1, 0.9)] },
  { id: "shave", prop: "razor", grip: BASIN_GRIPS.razor, kind: "skin", windows: pick(shave, [0, 2, 6, 8]) },
  { id: "beard_trim", prop: "trimmer", grip: BASIN_GRIPS.trimmer, kind: "skin", windows: pick(trim, [0, 2, 4, 6, 8, 10]) },
  { id: "hair_comb", prop: "comb", grip: BASIN_GRIPS.comb, kind: "hair", windows: pick(combs, [0, 2, 4]) },
  { id: "hair_dry", prop: "hair_dryer", grip: BASIN_GRIPS.hair_dryer, kind: "air", windows: pick(dry, [0, 1, 2, 3], 0, 1) },
  { id: "face_mask", prop: null, grip: null, kind: "palm", side: "R", windows: dabs("face_mask") },
  { id: "cream", prop: null, grip: null, kind: "palm", side: "R", windows: dabs("cream") },
  { id: "makeup", prop: "makeup_brush", grip: VANITY_GRIPS.brush, kind: "skin", windows: [span(MAKEUP.loopMarks, 1), span(MAKEUP.loopMarks, 3), span(MAKEUP.loopMarks, 5, 0.35, 0.95)] },
  { id: "nail_clip", prop: "nail_clipper", grip: VANITY_GRIPS.clipper, kind: "hand", windows: [[0.35, 4.9]] },
  { id: "nail_polish", prop: "polish_brush", grip: VANITY_GRIPS.polish_brush, kind: "hand", windows: [span(POLISH.loopMarks, 1), span(POLISH.loopMarks, 2), span(POLISH.loopMarks, 4), span(POLISH.loopMarks, 5), span(POLISH.loopMarks, 7)] },
];

type Rigged = { rig: ReturnType<typeof buildRig>; head: { w: number; h: number; d: number; y: number; z: number }; bevel: number };

const rigs = new Map<BodyType, Rigged>();

function rigOf(body: BodyType): Rigged {
  let r = rigs.get(body);
  if (!r) {
    const P = proportionsFor(body);
    r = { rig: buildRig(lookFor(body)), head: P.head, bevel: P.bevel };
    rigs.set(body, r);
  }
  return r;
}

function pose(r: Rigged, af: ActorFrame): THREE.Matrix4 {
  r.rig.root.position.set(af.x, af.rootY, af.y);
  r.rig.root.rotation.y = af.heading;
  applyPose(r.rig, af.pose);
  r.rig.root.updateMatrixWorld(true);
  return r.rig.joints.head.matrixWorld.clone();
}

function headDistance(r: Rigged, head: THREE.Matrix4, world: THREE.Vector3): number {
  const p = world.clone().applyMatrix4(head.clone().invert());
  const H = r.head;
  const b = r.bevel;
  const q = new THREE.Vector3(Math.abs(p.x) - (H.w / 2 - b), Math.abs(p.y - H.y) - (H.h / 2 - b), Math.abs(p.z - H.z) - (H.d / 2 - b));
  const outside = new THREE.Vector3(Math.max(q.x, 0), Math.max(q.y, 0), Math.max(q.z, 0)).length();
  return outside + Math.min(Math.max(q.x, q.y, q.z), 0) - b;
}

function tipOf(af: ActorFrame, prop: string, grip: Grip): { tip: THREE.Vector3; axis: THREE.Vector3; held: number } | null {
  const h = af.held.find((x) => x.kind === prop && x.opacity > 0.5);
  if (!h) return null;
  const m = heldMatrix(af, h);
  const tip = new THREE.Vector3(...grip.tip).applyMatrix4(m);
  const axis = new THREE.Vector3(...grip.axis).transformDirection(m);
  const held = h.hand ? palmWorld(af, h.hand).distanceTo(new THREE.Vector3(...grip.grip).applyMatrix4(m)) : 0;
  return { tip, axis, held };
}

function fingers(af: ActorFrame, side: "L" | "R"): THREE.Vector3[] {
  const hand = af.skeleton[`hand.${side}`];
  const root = new THREE.Matrix4().compose(new THREE.Vector3(af.x, af.rootY, af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
  return [-PALM, -PALM - 0.03, -PALM - 0.055].map((y) => new THREE.Vector3(0, y, 0.01).applyMatrix4(hand).applyMatrix4(root));
}

function check(c: Case, body: BodyType, item: string | null): string[] {
  const m = move(c.id);
  const run = runFor(m, item, { body });
  const r = rigOf(body);
  const out: string[] = [];
  for (const [a, b] of c.windows) {
    const n = Math.max(1, Math.round((b - a) * FPS));
    for (let i = 0; i <= n; i++) {
      const lt = a + ((b - a) * i) / n;
      const af = run.actor.at(m.enter + Math.min(lt, m.loop - 1e-3));
      const head = pose(r, af);
      const at = `${body} ${c.id} at ${lt.toFixed(2)}`;
      if (c.kind === "palm") {
        const d = Math.min(...fingers(af, c.side!).map((p) => Math.abs(headDistance(r, head, p))));
        if (d > PALM_FACE) out.push(`${at}: ${c.side} hand ${d.toFixed(3)} m off the face`);
        continue;
      }
      const tip = tipOf(af, c.prop!, c.grip!);
      if (!tip) {
        out.push(`${at}: no ${c.prop} in hand`);
        continue;
      }
      if (tip.held > GRIPPED) out.push(`${at}: ${c.prop} grip ${tip.held.toFixed(3)} m from the palm`);
      if (c.kind === "hand") {
        const d = Math.min(...fingers(af, "L").map((p) => p.distanceTo(tip.tip)));
        if (d > FINGERS) out.push(`${at}: ${c.prop} ${d.toFixed(3)} m from the left fingers`);
        continue;
      }
      const d = headDistance(r, head, tip.tip);
      if (c.kind === "skin" && Math.abs(d) > SKIN) out.push(`${at}: ${c.prop} ${d.toFixed(3)} m from the skin`);
      if (c.kind === "hair" && (d > HAIR.out || d < -HAIR.in)) out.push(`${at}: ${c.prop} ${d.toFixed(3)} m from the scalp`);
      if (c.kind === "air") {
        const center = new THREE.Vector3(0, r.head.y, r.head.z).applyMatrix4(head);
        const aim = tip.axis.angleTo(center.clone().sub(tip.tip)) * D;
        if (d < AIR.near || d > AIR.far) out.push(`${at}: ${c.prop} ${d.toFixed(3)} m from the head`);
        if (aim > AIR.aim) out.push(`${at}: ${c.prop} aims ${aim.toFixed(0)}° off the head`);
      }
    }
  }
  return out;
}

describe("personal care touches the face, hair and hands where it should", () => {
  for (const c of CASES) {
    it(`${c.id} ${c.prop ?? `${c.side} hand`} meets the ${c.kind} through its windows`, () => {
      const m = move(c.id);
      const problems: string[] = [];
      for (const body of bodiesFor(m)) for (const item of itemsFor(m)) problems.push(...check(c, body, item));
      expect(problems.slice(0, 8)).toEqual([]);
    });
  }
});

const MIRROR = { clear: 0.08, joints: ["head", "hand.L", "hand.R", "forearm.L", "forearm.R"] as const, moves: ["face_wash", "shave", "beard_trim", "hair_comb", "hair_dry", "face_mask", "cream"] };

function mirrorPlane(item: string): { at: THREE.Vector3; n: THREE.Vector3 } {
  const live = buildLive(spot(item).place);
  live.root.updateMatrixWorld(true);
  let face: THREE.Object3D | null = null;
  live.root.traverse((o) => {
    if (o.name === "face.mirror") face = o;
  });
  if (!face) throw new Error(`${item} has no mirror`);
  const m = (face as THREE.Object3D).matrixWorld;
  return { at: new THREE.Vector3().setFromMatrixPosition(m), n: new THREE.Vector3(0, 0, 1).transformDirection(m) };
}

describe("the washbasin's mirror glass stays out of reach of every care move", () => {
  for (const id of MIRROR.moves) {
    it(`${id} keeps the head, arms and held props in front of the mirror`, () => {
      const m = move(id);
      const problems: string[] = [];
      for (const body of bodiesFor(m))
        for (const item of itemsFor(m)) {
          const plane = mirrorPlane(item!);
          const run = runFor(m, item, { body });
          const n = Math.ceil(run.end * FPS);
          for (let i = 0; i <= n; i++) {
            const t = i / FPS;
            const af = run.actor.at(t);
            const root = new THREE.Matrix4().compose(new THREE.Vector3(af.x, af.rootY, af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), af.heading), new THREE.Vector3(1, 1, 1));
            const points: [string, THREE.Vector3][] = MIRROR.joints.map((j) => [j, new THREE.Vector3().setFromMatrixPosition(af.skeleton[j]).applyMatrix4(root)]);
            for (const h of af.held) points.push([h.kind, new THREE.Vector3().setFromMatrixPosition(heldMatrix(af, h))]);
            for (const [what, p] of points) {
              const d = p.clone().sub(plane.at).dot(plane.n);
              if (d < MIRROR.clear) problems.push(`${body} ${item} at ${t.toFixed(2)}: ${what} ${d.toFixed(3)} m from the mirror`);
            }
          }
        }
      expect(problems.slice(0, 6)).toEqual([]);
    });
  }
});
