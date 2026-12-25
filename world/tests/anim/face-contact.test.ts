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
import {
  BUILDS,
  lookFor,
  type BodyType,
  type Build,
} from "../../src/character/outfit";
import { buildProp } from "../../src/fx/props";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { HELD_REACH } from "./beat";
import { FPS, bodiesFor, itemsFor, move, runFor } from "./harness";

const CONTACT = 0.025;
const AIM = { stick: 45, vessel: 60, pad: 30, ball: 180 };
const D = 180 / Math.PI;
const OUTSIDE = 0.3;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

type Shape = keyof typeof AIM;
type Anchor = "mouth" | "ear.L" | "ear.R";
type Window = [number, number];
type Case = {
  id: string;
  prop: string;
  shape: Shape;
  anchor: Anchor[];
  hand: "L" | "R" | null;
  window: Window;
};

function full(b: [number, number, number]): Window {
  const edge = (b[1] - b[0] - b[2]) / 2;
  return [b[0] + edge, b[1] - edge];
}

function within(marks: number[], i: number, k: [number, number]): Window {
  return [
    marks[i] + (marks[i + 1] - marks[i]) * k[0],
    marks[i] + (marks[i + 1] - marks[i]) * k[1],
  ];
}

const CASES: Case[] = [
  {
    id: "brush",
    prop: "toothbrush",
    shape: "stick",
    anchor: ["mouth"],
    hand: "R",
    window: [BRUSH.loopMarks[0], BRUSH.loopMarks[1]],
  },
  {
    id: "drink",
    prop: "tall_glass",
    shape: "vessel",
    anchor: ["mouth"],
    hand: "R",
    window: full(DRINK.sip),
  },
  {
    id: "coffee",
    prop: "espresso",
    shape: "vessel",
    anchor: ["mouth"],
    hand: "R",
    window: full(COFFEE.sip),
  },
  {
    id: "wine",
    prop: "wine_glass",
    shape: "vessel",
    anchor: ["mouth"],
    hand: "R",
    window: within(WINE.loopMarks, 2, WINE.sip),
  },
  {
    id: "snack",
    prop: "snack_bar",
    shape: "stick",
    anchor: ["mouth"],
    hand: "R",
    window: full(SNACK.bite),
  },
  {
    id: "fruit",
    prop: "fruit",
    shape: "ball",
    anchor: ["mouth"],
    hand: "R",
    window: full(FRUIT.bite),
  },
  {
    id: "eat",
    prop: "fork",
    shape: "stick",
    anchor: ["mouth"],
    hand: "R",
    window: full(EAT.bite),
  },
  {
    id: "listen_audio",
    prop: "headphones",
    shape: "pad",
    anchor: ["ear.L", "ear.R"],
    hand: null,
    window: [0, DESK_MOVES.listen.loop],
  },
  {
    id: "search_audio",
    prop: "headphones",
    shape: "pad",
    anchor: ["ear.R"],
    hand: null,
    window: [0, DESK_MOVES.scrub.loop],
  },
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
    for (let i = 0; i < pos.count; i++)
      points.push(
        new THREE.Vector3()
          .fromBufferAttribute(pos, i)
          .applyMatrix4(mesh.matrixWorld),
      );
    out.push({
      box: mesh.geometry.boundingBox!.clone(),
      m: mesh.matrixWorld.clone(),
      points,
    });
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
  return new THREE.Vector3(
    d.x >= 0 ? b.max.x : b.min.x,
    d.y >= 0 ? b.max.y : b.min.y,
    d.z >= 0 ? b.max.z : b.min.z,
  ).applyMatrix4(p.m);
}

type End = { tip: THREE.Vector3; axis: THREE.Vector3 | null };

function onlyOne(kind: string, name: string): Part {
  const p = partsOf(kind, name);
  if (p.length !== 1)
    throw new Error(`${kind} needs one ${name} mesh, has ${p.length}`);
  return p[0];
}

function endOf(c: Case, anchor: Anchor, local: THREE.Vector3): End {
  if (c.shape === "stick") {
    const tip = onlyOne(c.prop, "prop.tip");
    const handle = onlyOne(c.prop, "prop.handle");
    const axis = centerOf(tip).sub(centerOf(handle)).normalize();
    const along = support(tip, axis);
    const center = centerOf(tip);
    const end = center
      .clone()
      .addScaledVector(axis, along.clone().sub(center).dot(axis));
    return { tip: end, axis };
  }
  if (c.shape === "ball") {
    const ball = onlyOne(c.prop, "prop.tip");
    const center = centerOf(ball);
    const r = ball.box.getSize(new THREE.Vector3()).x / 2;
    return {
      tip: center
        .clone()
        .addScaledVector(local.clone().sub(center).normalize(), r),
      axis: null,
    };
  }
  if (c.shape === "vessel") {
    const v = onlyOne(c.prop, "prop.vessel");
    const top = Math.max(...v.points.map((p) => p.y));
    const bottom = Math.min(...v.points.map((p) => p.y));
    const mid = centerOf(v);
    const r = Math.max(
      ...v.points
        .filter((p) => p.y > top - 1e-4)
        .map((p) => Math.hypot(p.x - mid.x, p.z - mid.z)),
    );
    const flat = new THREE.Vector2(local.x - mid.x, local.z - mid.z);
    if (flat.lengthSq() > 1e-12) flat.normalize().multiplyScalar(r);
    return {
      tip: new THREE.Vector3(mid.x + flat.x, top, mid.z + flat.y),
      axis: new THREE.Vector3(0, top - bottom, 0).normalize(),
    };
  }
  const sx = anchor === "ear.L" ? 1 : -1;
  const pad = partsOf(c.prop, "prop.pad").find(
    (p) => Math.sign(centerOf(p).x) === sx,
  );
  if (!pad) throw new Error(`${c.prop} has no pad on side ${sx}`);
  const inward = new THREE.Vector3(-sx, 0, 0);
  const center = centerOf(pad);
  const face = support(pad, inward);
  return { tip: new THREE.Vector3(face.x, center.y, center.z), axis: inward };
}

type Face = {
  rig: ReturnType<typeof buildRig>;
  mouth: THREE.Mesh;
  ears: THREE.Mesh[];
};

const faces = new Map<string, Face>();

function faceOf(body: BodyType, build: Build): Face {
  let f = faces.get(`${body}:${build}`);
  if (f) return f;
  const rig = buildRig(lookFor(body, undefined, build));
  let mouth: THREE.Mesh | null = null;
  const ears: THREE.Mesh[] = [];
  rig.root.traverse((o) => {
    if (o.name === "body.mouth") mouth = o as THREE.Mesh;
    if (o.name === "body.ear") ears.push(o as THREE.Mesh);
  });
  if (!mouth || ears.length !== 2)
    throw new Error(`${body} rig has no mouth or ears`);
  f = { rig, mouth, ears };
  faces.set(`${body}:${build}`, f);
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
  if (at === "mouth") {
    const anchor = new THREE.Vector3().setFromMatrixPosition(
      face.mouth.matrixWorld,
    );
    return {
      anchor,
      into: new THREE.Vector3(0, 0, -1).transformDirection(head),
    };
  }
  const sx = at === "ear.L" ? 1 : -1;
  const ear = face.ears.find((e) => Math.sign(e.position.x) === sx)!;
  const center = new THREE.Vector3().setFromMatrixPosition(ear.matrixWorld);
  const into = new THREE.Vector3(-sx, 0, 0).transformDirection(head);
  const ray = new THREE.Raycaster(
    center.clone().addScaledVector(into, -OUTSIDE),
    into,
    0,
    OUTSIDE,
  );
  const hit = ray.intersectObject(rig.joints.head, true)[0];
  if (!hit) throw new Error(`no surface over the ${at}`);
  return { anchor: hit.point.clone(), into };
}

type Sample = {
  t: number;
  d: number;
  aim: number;
  held: number;
  missing: boolean;
};

function measure(
  c: Case,
  item: string | null,
  body: BodyType,
  build: Build,
): Sample[] {
  const m = move(c.id);
  const run = runFor(m, item, { body, build });
  const face = faceOf(body, build);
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
      const aim = end.axis
        ? end.axis.clone().transformDirection(mx).angleTo(p.into) * D
        : 0;
      const held = c.hand
        ? palmWorld(af, c.hand).distanceTo(
            new THREE.Vector3().setFromMatrixPosition(mx),
          )
        : 0;
      out.push({
        t: lt,
        d: tip.distanceTo(p.anchor),
        aim,
        held,
        missing: false,
      });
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
        for (const build of BUILDS)
          for (const item of itemsFor(m)) {
            const s = measure(c, item, body, build);
            const where = `${body} ${build} ${item ?? "in place"}`;
            const missing = s.filter((x) => x.missing);
            if (missing.length)
              problems.push(
                `${where}: no ${c.prop} in hand at ${missing[0].t.toFixed(2)}`,
              );
            const far = s.filter((x) => !x.missing && x.d > CONTACT);
            if (far.length)
              problems.push(
                `${where}: working end ${Math.max(...far.map((x) => x.d)).toFixed(3)} m from the ${c.anchor.join("/")} (first at ${far[0].t.toFixed(2)})`,
              );
            const off = s.filter((x) => !x.missing && x.aim > AIM[c.shape]);
            if (off.length)
              problems.push(
                `${where}: points ${Math.max(...off.map((x) => x.aim)).toFixed(0)}° off the ${c.anchor.join("/")} (first at ${off[0].t.toFixed(2)})`,
              );
            const loose = s.filter((x) => !x.missing && x.held > HELD_REACH);
            if (loose.length)
              problems.push(
                `${where}: ${c.prop} ${Math.max(...loose.map((x) => x.held)).toFixed(3)} m from the ${c.hand} palm (first at ${loose[0].t.toFixed(2)})`,
              );
          }
      expect(problems).toEqual([]);
    });
  }
});
