import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { BRUSH } from "../../src/anim/kits/private/bath";
import { WINE } from "../../src/anim/kits/private/wine";
import { DESK_MOVES } from "../../src/anim/kits/review/desk";
import { COFFEE, DRINK } from "../../src/anim/kits/salon/kitchen";
import { SNACK } from "../../src/anim/kits/salon/fridge";
import { EAT } from "../../src/anim/kits/salon/multistop";
import { FRUIT } from "../../src/anim/kits/salon/seating";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { buildProp } from "../../src/fx/props";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { spot } from "../../src/anim/spots";
import { obbOf, type OBB } from "../obb";
import { HELD_REACH } from "./beat";
import { SCORES, loopSeconds } from "../../src/anim/kits/music/score";
import { VIOLIN_MOVE } from "../../src/anim/kits/music/violin";
import { BLOCK } from "../../src/character/rig";
import { FPS, bodiesFor, itemsFor, move, runFor } from "./harness";

const CONTACT = 0.025;
const AIM = { stick: 45, vessel: 60, pad: 30, ball: 180, rest: 45, lip: 30 };
const D = 180 / Math.PI;
const OUTSIDE = 0.3;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

type Shape = keyof typeof AIM;
type Anchor = "mouth" | "ear.L" | "ear.R" | "chin";
type Window = [number, number];
type Case = { id: string; prop: string; shape: Shape; anchor: Anchor[]; hand: "L" | "R" | null; window: Window };

function full(b: [number, number, number]): Window {
  const edge = (b[1] - b[0] - b[2]) / 2;
  return [b[0] + edge, b[1] - edge];
}

function within(marks: number[], i: number, k: [number, number]): Window {
  return [marks[i] + (marks[i + 1] - marks[i]) * k[0], marks[i] + (marks[i + 1] - marks[i]) * k[1]];
}

const CASES: Case[] = [
  { id: "brush", prop: "toothbrush", shape: "stick", anchor: ["mouth"], hand: "R", window: [BRUSH.loopMarks[0], BRUSH.loopMarks[1]] },
  { id: "drink", prop: "tall_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(DRINK.sip) },
  { id: "coffee", prop: "espresso", shape: "vessel", anchor: ["mouth"], hand: "R", window: full(COFFEE.sip) },
  { id: "wine", prop: "wine_glass", shape: "vessel", anchor: ["mouth"], hand: "R", window: within(WINE.loopMarks, 2, WINE.sip) },
  { id: "snack", prop: "snack_bar", shape: "stick", anchor: ["mouth"], hand: "R", window: full(SNACK.bite) },
  { id: "fruit", prop: "fruit", shape: "ball", anchor: ["mouth"], hand: "R", window: full(FRUIT.bite) },
  { id: "eat", prop: "fork", shape: "stick", anchor: ["mouth"], hand: "R", window: full(EAT.bite) },
  { id: "listen_audio", prop: "headphones", shape: "pad", anchor: ["ear.L", "ear.R"], hand: null, window: [0, DESK_MOVES.listen.loop] },
  { id: "search_audio", prop: "headphones", shape: "pad", anchor: ["ear.R"], hand: null, window: [0, DESK_MOVES.scrub.loop] },
  { id: "violin", prop: "violin", shape: "rest", anchor: ["chin"], hand: null, window: [0, loopSeconds(SCORES.violin)] },
  { id: "flute", prop: "flute", shape: "lip", anchor: ["mouth"], hand: null, window: [0, loopSeconds(SCORES.flute)] },
];

type Part = { box: THREE.Box3; m: THREE.Matrix4; points: THREE.Vector3[] };

function partsOf(kind: string, name: string): Part[] {
  const o = buildProp(kind);
  o.updateMatrixWorld(true);
  const out: Part[] = [];
  o.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh || mesh.name !== name) return;
    mesh.geometry.computeBoundingBox();
    const pos = mesh.geometry.getAttribute("position");
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    out.push({ box: mesh.geometry.boundingBox!.clone(), m: mesh.matrixWorld.clone(), points });
  });
  return out;
}

function centerOf(p: Part): THREE.Vector3 {
  return p.box.getCenter(new THREE.Vector3()).applyMatrix4(p.m);
}

function support(p: Part, dir: THREE.Vector3): THREE.Vector3 {
  const inv = new THREE.Matrix3().setFromMatrix4(p.m).transpose();
  const d = dir.clone().applyMatrix3(inv);
  const b = p.box;
  return new THREE.Vector3(d.x >= 0 ? b.max.x : b.min.x, d.y >= 0 ? b.max.y : b.min.y, d.z >= 0 ? b.max.z : b.min.z).applyMatrix4(p.m);
}

type End = { tip: THREE.Vector3; axis: THREE.Vector3 | null };

function onlyOne(kind: string, name: string): Part {
  const p = partsOf(kind, name);
  if (p.length !== 1) throw new Error(`${kind} needs one ${name} mesh, has ${p.length}`);
  return p[0];
}

function endOf(c: Case, anchor: Anchor, local: THREE.Vector3): End {
  if (c.shape === "stick") {
    const tip = onlyOne(c.prop, "prop.tip");
    const handle = onlyOne(c.prop, "prop.handle");
    const axis = centerOf(tip).sub(centerOf(handle)).normalize();
    const along = support(tip, axis);
    const center = centerOf(tip);
    const end = center.clone().addScaledVector(axis, along.clone().sub(center).dot(axis));
    return { tip: end, axis };
  }
  if (c.shape === "rest" || c.shape === "lip") {
    const part = onlyOne(c.prop, c.shape === "rest" ? "prop.chinrest" : "prop.lip");
    const b = part.box;
    const top = c.shape === "rest" ? new THREE.Vector3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.max.z) : new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
    const axis = c.shape === "rest" ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    return { tip: top.applyMatrix4(part.m), axis: axis.transformDirection(part.m) };
  }
  if (c.shape === "ball") {
    const ball = onlyOne(c.prop, "prop.tip");
    const center = centerOf(ball);
    const r = ball.box.getSize(new THREE.Vector3()).x / 2;
    return { tip: center.clone().addScaledVector(local.clone().sub(center).normalize(), r), axis: null };
  }
  if (c.shape === "vessel") {
    const v = onlyOne(c.prop, "prop.vessel");
    const top = Math.max(...v.points.map((p) => p.y));
    const bottom = Math.min(...v.points.map((p) => p.y));
    const mid = centerOf(v);
    const r = Math.max(...v.points.filter((p) => p.y > top - 1e-4).map((p) => Math.hypot(p.x - mid.x, p.z - mid.z)));
    const flat = new THREE.Vector2(local.x - mid.x, local.z - mid.z);
    if (flat.lengthSq() > 1e-12) flat.normalize().multiplyScalar(r);
    return { tip: new THREE.Vector3(mid.x + flat.x, top, mid.z + flat.y), axis: new THREE.Vector3(0, top - bottom, 0).normalize() };
  }
  const sx = anchor === "ear.L" ? 1 : -1;
  const pad = partsOf(c.prop, "prop.pad").find((p) => Math.sign(centerOf(p).x) === sx);
  if (!pad) throw new Error(`${c.prop} has no pad on side ${sx}`);
  const inward = new THREE.Vector3(-sx, 0, 0);
  const center = centerOf(pad);
  const face = support(pad, inward);
  return { tip: new THREE.Vector3(face.x, center.y, center.z), axis: inward };
}

type Face = { rig: ReturnType<typeof buildRig>; mouth: THREE.Mesh; ears: THREE.Mesh[] };

const faces = new Map<BodyType, Face>();

function faceOf(body: BodyType): Face {
  let f = faces.get(body);
  if (f) return f;
  const rig = buildRig(lookFor(body));
  let mouth: THREE.Mesh | null = null;
  const ears: THREE.Mesh[] = [];
  rig.root.traverse((o) => {
    if (o.name === "body.mouth") mouth = o as THREE.Mesh;
    if (o.name === "body.ear") ears.push(o as THREE.Mesh);
  });
  if (!mouth || ears.length !== 2) throw new Error(`${body} rig has no mouth or ears`);
  f = { rig, mouth, ears };
  faces.set(body, f);
  return f;
}

type Probe = { anchor: THREE.Vector3; into: THREE.Vector3 };

function probe(face: Face, af: ActorFrame, at: Anchor): Probe {
  const { rig } = face;
  rig.root.position.set(af.x, af.rootY, af.y);
  rig.root.rotation.y = af.heading;
  applyPose(rig, af.pose);
  rig.root.updateMatrixWorld(true);
  const head = rig.joints.head.matrixWorld;
  if (at === "chin") {
    const H = BLOCK.head;
    const into = new THREE.Vector3(0, 1, 0).transformDirection(head);
    const start = new THREE.Vector3(VIOLIN_MOVE.chin[0], H.y - H.h / 2 - OUTSIDE, VIOLIN_MOVE.chin[2]).applyMatrix4(head);
    const hit = new THREE.Raycaster(start, into, 0, OUTSIDE * 2).intersectObject(rig.joints.head, true)[0];
    if (!hit) throw new Error("no surface under the chin");
    return { anchor: hit.point.clone(), into };
  }
  if (at === "mouth") {
    const anchor = new THREE.Vector3().setFromMatrixPosition(face.mouth.matrixWorld);
    return { anchor, into: new THREE.Vector3(0, 0, -1).transformDirection(head) };
  }
  const sx = at === "ear.L" ? 1 : -1;
  const ear = face.ears.find((e) => Math.sign(e.position.x) === sx)!;
  const center = new THREE.Vector3().setFromMatrixPosition(ear.matrixWorld);
  const into = new THREE.Vector3(-sx, 0, 0).transformDirection(head);
  const ray = new THREE.Raycaster(center.clone().addScaledVector(into, -OUTSIDE), into, 0, OUTSIDE);
  const hit = ray.intersectObject(rig.joints.head, true)[0];
  if (!hit) throw new Error(`no surface over the ${at}`);
  return { anchor: hit.point.clone(), into };
}

type Sample = { t: number; d: number; aim: number; held: number; missing: boolean };

function measure(c: Case, item: string | null, body: BodyType): Sample[] {
  const m = move(c.id);
  const run = runFor(m, item, { body });
  const face = faceOf(body);
  const out: Sample[] = [];
  const n = Math.max(1, Math.round((c.window[1] - c.window[0]) * FPS));
  for (let i = 0; i <= n; i++) {
    const lt = c.window[0] + ((c.window[1] - c.window[0]) * i) / n;
    const af = run.actor.at(m.enter + Math.min(lt, m.loop - 1e-3));
    const h = af.held.find((x) => x.kind === c.prop && x.opacity > 0.5);
    if (!h) {
      out.push({ t: lt, d: Infinity, aim: 180, held: Infinity, missing: true });
      continue;
    }
    const mx = heldMatrix(af, h);
    const inv = mx.clone().invert();
    for (const at of c.anchor) {
      const p = probe(face, af, at);
      const end = endOf(c, at, p.anchor.clone().applyMatrix4(inv));
      const tip = end.tip.clone().applyMatrix4(mx);
      const angle = end.axis ? end.axis.clone().transformDirection(mx).angleTo(p.into) * D : 0;
      const aim = c.shape === "lip" ? Math.abs(90 - angle) : angle;
      const held = c.hand ? palmWorld(af, c.hand).distanceTo(new THREE.Vector3().setFromMatrixPosition(mx)) : 0;
      out.push({ t: lt, d: tip.distanceTo(p.anchor), aim, held, missing: false });
    }
  }
  return out;
}

describe("a prop brought to the face touches the rig's mouth or ear with its working end and points into it", () => {
  for (const c of CASES.filter((x) => !pick || pick.has(x.id))) {
    it(`${c.id} puts the ${c.prop} on the ${c.anchor.join(" and ")} through its contact window`, () => {
      const problems: string[] = [];
      const m = move(c.id);
      for (const body of bodiesFor(m))
        for (const item of itemsFor(m)) {
          const s = measure(c, item, body);
          const where = `${body} ${item ?? "in place"}`;
          const missing = s.filter((x) => x.missing);
          if (missing.length) problems.push(`${where}: no ${c.prop} in hand at ${missing[0].t.toFixed(2)}`);
          const far = s.filter((x) => !x.missing && x.d > CONTACT);
          if (far.length) problems.push(`${where}: working end ${Math.max(...far.map((x) => x.d)).toFixed(3)} m from the ${c.anchor.join("/")} (first at ${far[0].t.toFixed(2)})`);
          const off = s.filter((x) => !x.missing && x.aim > AIM[c.shape]);
          if (off.length) problems.push(`${where}: points ${Math.max(...off.map((x) => x.aim)).toFixed(0)}° off the ${c.anchor.join("/")} (first at ${off[0].t.toFixed(2)})`);
          const loose = s.filter((x) => !x.missing && x.held > HELD_REACH);
          if (loose.length) problems.push(`${where}: ${c.prop} ${Math.max(...loose.map((x) => x.held)).toFixed(3)} m from the ${c.hand} palm (first at ${loose[0].t.toFixed(2)})`);
        }
      expect(problems).toEqual([]);
    });
  }
});

const SHOULDER = { contact: CONTACT, sink: 0.02 };

function pointToObb(p: THREE.Vector3, o: OBB): { out: number; depth: number } {
  const d = p.clone().sub(o.center);
  let out = 0;
  let depth = Infinity;
  for (let i = 0; i < 3; i++) {
    const v = d.dot(o.axes[i]);
    const over = Math.abs(v) - o.half[i];
    if (over > 0) out += over * over;
    depth = Math.min(depth, -over);
  }
  return { out: Math.sqrt(out), depth: out > 0 ? 0 : depth };
}

describe("the harp leans on the player's right shoulder", () => {
  it.skipIf(pick && !pick.has("harp"))("harp rests its soundbox top on the rig's right shoulder through the loop without sinking into it", () => {
    const m = move("harp");
    const problems: string[] = [];
    for (const body of bodiesFor(m))
      for (const item of itemsFor(m)) {
        const run = runFor(m, item, { body });
        const rig = faceOf(body).rig;
        const live = buildLive(spot(item!).place);
        let shoulder: THREE.Mesh | null = null;
        rig.root.traverse((o) => {
          if (o.name === "body.shoulder" && o.parent?.name === "upperArm.R") shoulder = o as THREE.Mesh;
        });
        if (!shoulder) throw new Error("no right shoulder");
        const sh = shoulder as THREE.Mesh;
        const n = Math.round(m.loop * FPS);
        let far = 0;
        let sink = 0;
        for (let i = 0; i <= n; i += 3) {
          const af = run.actor.at(m.enter + Math.min((i / FPS), m.loop - 1e-3));
          rig.root.position.set(af.x, af.rootY, af.y);
          rig.root.rotation.y = af.heading;
          applyPose(rig, af.pose);
          rig.root.updateMatrixWorld(true);
          const state = af.items.find((x) => x.id === live.id);
          if (state) live.update(state);
          live.root.updateMatrixWorld(true);
          const boxes: OBB[] = [];
          live.root.traverse((o) => {
            if (o.name === "harp.soundbox" && (o as THREE.Mesh).isMesh) boxes.push(obbOf(o as THREE.Mesh));
          });
          const top = boxes.reduce((a, b) => (b.center.y > a.center.y ? b : a));
          const pos = sh.geometry.getAttribute("position");
          let best = Infinity;
          let deep = 0;
          for (let k = 0; k < pos.count; k++) {
            const p = new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(sh.matrixWorld);
            const r = pointToObb(p, top);
            best = Math.min(best, r.out);
            deep = Math.max(deep, r.depth);
          }
          far = Math.max(far, best);
          sink = Math.max(sink, deep);
        }
        if (far > SHOULDER.contact) problems.push(`${body} ${item}: soundbox top ${far.toFixed(3)} m from the right shoulder`);
        if (sink > SHOULDER.sink) problems.push(`${body} ${item}: shoulder sinks ${sink.toFixed(3)} m into the soundbox`);
      }
    expect(problems).toEqual([]);
  });
});
