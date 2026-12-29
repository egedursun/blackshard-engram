import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { buildCtx } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { BODIES, lookFor } from "../../src/character/outfit";
import { palmWorld } from "../../src/fx/held";
import { placed } from "../../src/items/catalog";
import { FLUSH } from "../../src/items/kit";
import { SERVED } from "../../src/items/meals";
import { lookOf } from "../../src/fx/props/meals";
import { PACED_SPEEDS } from "../../src/anim/paced";
import { stationPlacements } from "../../src/station/registry";
import { PARK_DIMS } from "../../src/station/park/dims";
import { BENCH, PICNIC, PICNIC_STEPS, THERMOS_BEVERAGES, WAYS, picnicMove, thermosMove, timesOf, waySeconds, type BuffetOrder } from "../../src/anim/kits/park/buffet-plan";
import { counterSpot, counterYaw, handleOf, kioskOf } from "../../src/anim/kits/park/buffet-kiosk";
import { onCounter } from "../../src/anim/kits/park/buffet-robot";
import { tripOf } from "../../src/anim/kits/park/buffet-trip";
import { GROUND, PICNIC_AT, blanketCentre, placeOf } from "../../src/anim/kits/park/buffet-ground";
import { FOLD, FOLDED_HEIGHT, flatCells, panelHeld } from "../../src/anim/kits/park/buffet-fold";
import { picnicBeats } from "../../src/anim/kits/park/buffet-picnic";
import { dishGrip } from "../../src/anim/kits/park/buffet-eat";
import { heldMatrix } from "../../src/fx/held";
import { buildProp } from "../../src/fx/props";
import { itemsFor } from "../anim/harness";
import { REACH_TOL, runFor } from "../anim/harness";
import { HELD_REACH } from "../anim/beat";
import { pathOf } from "../../src/anim/kits/kit";

// The engram's side of the park buffet: the way fits its budget from every copy, the hands are on the basket's handle
// and the thermos while they are carried, the hand-overs at the counter are at the robot's transform, the sitter sits
// on the blanket (not in the ground, not floating) in the middle of its near half with the basket beside it, eats
// sitting up (as upright as at the dining table) with the dish held in the left hand at the lap, the blanket opens
// out and folds up fold by fold with no face on another, and it lies flat on the mown patch with no face on it.

const MEALS = [...new Map(SERVED.map((m) => [`${m.utensil}:${lookOf(m.id).vessel}`, m])).values()];
const PICNICS = MEALS.map((m) => move(picnicMove(m)));
const THERMOS = [THERMOS_BEVERAGES[0], THERMOS_BEVERAGES[2]].map((b) => move(thermosMove(b)));
const KS = copiesOf("park_kiosk")[0];
const k = kioskOf(KS);

const gap = (a: THREE.Vector3 | number[], b: number[]) => {
  const p = a instanceof THREE.Vector3 ? [a.x, a.y, a.z] : a;
  return Math.hypot(p[0] - b[0], p[1] - b[1], p[2] - b[2]);
};

function orderOf(id: string): BuffetOrder {
  if (id.startsWith("park_picnic.")) return { kind: "picnic", meal: SERVED.find((m) => picnicMove(m) === id)! };
  return { kind: "thermos", drink: THERMOS_BEVERAGES.find((b) => thermosMove(b) === id)! };
}

describe("park buffet: the way between the kiosk and the place", () => {
  it("fits every picnic place and every bench into the way's budget at every walking pace", () => {
    for (const [kind, budget] of [
      [PICNIC, WAYS.picnic],
      [BENCH, WAYS.bench],
    ] as const)
      for (const s of copiesOf(kind)) {
        const m = move(kind === PICNIC ? picnicMove(SERVED[0]) : thermosMove(THERMOS_BEVERAGES[0]));
        const ctx = buildCtx(m, s.id, { x: 0, y: 0, heading: 0 }, null, false);
        const len = pathOf(tripOf(ctx).route).length;
        expect(len, s.id).toBeLessThanOrEqual(budget);
        for (const v of PACED_SPEEDS) expect(waySeconds(len, v), `${s.id} at ${v}`).toBeLessThanOrEqual(waySeconds(budget, v));
      }
  });

  it("gives every buffet move its legs, the server's walk paced like the house `eat`", () => {
    for (const m of [...PICNICS, ...THERMOS]) {
      const T = timesOf(orderOf(m.id));
      expect(m.enter).toBeCloseTo(T.enter, 6);
      expect(m.exit).toBeCloseTo(T.exit, 6);
      const legs = m.legs!;
      expect(legs.filter((l) => l.phase === "enter").reduce((a, l) => a + l.dur, 0)).toBeCloseTo(m.enter, 6);
      expect(legs.filter((l) => l.phase === "exit").reduce((a, l) => a + l.dur, 0)).toBeCloseTo(m.exit, 6);
      for (const v of PACED_SPEEDS) {
        const p = m.paced!(v);
        const P = timesOf(orderOf(m.id), v);
        expect(p.enter).toBeCloseTo(P.enter, 6);
        expect(p.exit).toBeCloseTo(P.exit, 6);
      }
    }
  });
});

describe("park buffet: hands on the basket's handle and the thermos while they are carried", () => {
  for (const m of [PICNICS[0], THERMOS[0]])
    for (const s of copiesOf(m.item!))
      it(`${m.id} at ${s.id}`, () => {
        const run = runFor(m, s.id, { loops: 1 });
        const T = timesOf(orderOf(m.id));
        const trip = tripOf(buildCtx(m, s.id, { x: 0, y: 0, heading: 0 }, null, false));
        const problems: string[] = [];
        // The way out and the way back: the order hangs from the right hand the whole time.
        const exitAt = m.enter + m.loop;
        const pack = T.pack + Math.max(0, T.walk - trip.own);
        const spans: [number, number][] = [
          [T.leave, T.leave + trip.own],
          [exitAt + pack, exitAt + pack + trip.own],
        ];
        for (const [a, b] of spans)
          for (let t = a; t <= b; t += 0.2) {
            const af = run.actor.at(t);
            const grip = gripOf(m.id, af);
            if (!grip) {
              problems.push(`nothing carried at ${t.toFixed(1)}`);
              continue;
            }
            const d = gap(palmWorld(af, "R"), grip);
            if (d > HOLD) problems.push(`right palm ${d.toFixed(3)} m from the grip at ${t.toFixed(1)}`);
            if ((af.reach?.R ?? 0) > REACH_TOL) problems.push(`right hand misses its target by ${(af.reach!.R ?? 0).toFixed(3)} at ${t.toFixed(1)}`);
          }
        expect(problems.slice(0, 8)).toEqual([]);
      });
});

// How close the palm is to the handle's bar or the flask's grip (the palm's point sits on the bar, the fingers round it).
const HOLD = HELD_REACH;

function gripOf(id: string, af: ActorFrame): number[] | null {
  if (id.startsWith("park_picnic.")) {
    const b = af.held.find((h) => h.kind === "park.basket.body" && h.opacity > 0.5);
    if (!b) return null;
    return handleOf(b.at!, af.heading + (b.rot?.[1] ?? 0));
  }
  const th = af.held.find((h) => h.kind === "park.thermos" && h.opacity > 0.5);
  if (!th) return null;
  const yaw = af.heading + (th.rot?.[1] ?? 0);
  const d = PARK_DIMS.thermos.w / 2 + 0.012;
  return [th.at![0] - Math.sin(yaw) * d, th.at![1] + 0.13, th.at![2] - Math.cos(yaw) * d];
}

describe("park buffet: the hand-overs at the counter are at the robot's transform", () => {
  for (const m of [PICNICS[0], THERMOS[0]])
    it(m.id, () => {
      const s = copiesOf(m.item!)[0];
      const T = timesOf(orderOf(m.id));
      const run = runFor(m, s.id, { loops: 1 });
      const lead = (af: ActorFrame) => af.held.find((h) => (h.kind === "park.basket.body" || h.kind === "park.thermos") && h.opacity > 0.001);
      // Fully the engram's from the frame its hand closes on it, at exactly the place and turn the robot left it.
      const got = lead(run.actor.at(T.grab + 1e-3))!;
      const robot = onCounter(k, orderOf(m.id)).find((h) => h.kind === got.kind)!;
      const af = run.actor.at(T.grab + 1e-3);
      expect(got.opacity).toBeCloseTo(1, 6);
      expect(gap(got.at!, robot.at!)).toBeLessThan(1e-3);
      expect(Math.abs(Math.atan2(Math.sin(af.heading + (got.rot?.[1] ?? 0) - robot.rot![1]), Math.cos(af.heading + (got.rot?.[1] ?? 0) - robot.rot![1])))).toBeLessThan(1e-3);
      // Set back on the counter where the robot takes it from: at the counter's spot and turn.
      const exitAt = m.enter + m.loop;
      const set = run.actor.at(exitAt + T.handed + 1e-3);
      const back = lead(set)!;
      expect(gap(back.at!, counterSpot(k))).toBeLessThan(1e-3);
      const yaw = set.heading + (back.rot?.[1] ?? 0);
      expect(Math.abs(Math.atan2(Math.sin(yaw - counterYaw(k)), Math.cos(yaw - counterYaw(k))))).toBeLessThan(1e-3);
    });
});

// --- sitting on the blanket ----------------------------------------------------------------------------------------

let lowName = "";

const ARMS = /hand|forearm|upperArm|thumb|cuff|elbow|finger/;

const rigs = new Map<string, ReturnType<typeof buildRig>>();

function lowest(af: ActorFrame, body: "male" | "female"): { min: number; seat: number } {
  let rig = rigs.get(body);
  if (!rig) rigs.set(body, (rig = buildRig(lookFor(body))));
  rig.root.position.set(af.x, af.rootY, af.y);
  rig.root.rotation.y = af.heading;
  applyPose(rig, af.pose);
  rig.root.updateMatrixWorld(true);
  let min = Infinity;
  let seat = Infinity;
  lowName = "";
  const v = new THREE.Vector3();
  rig.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // The arms reach into the basket on the grass beside the blanket; the body that sits is the rest.
    if (!mesh.isMesh || !mesh.visible || ARMS.test(mesh.name) || ARMS.test(mesh.parent?.name ?? "")) return;
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (v.y < min) {
        min = v.y;
        lowName = `${mesh.parent?.name}/${mesh.name}`;
      }
      if (/hips|thigh|pelvis|body\.(hips|seat|pants|trousers|skirt)/.test(mesh.name) || /hips|thigh/.test(mesh.parent?.name ?? "")) seat = Math.min(seat, v.y);
    }
  });
  return { min, seat };
}

describe("park buffet: the sitter sits on the blanket, neither in the ground nor above it", () => {
  for (const body of BODIES)
    it(`${body}: through the sitting down, the meal and the standing up`, () => {
      const m = PICNICS[0];
      const s = copiesOf(PICNIC)[0];
      const run = runFor(m, s.id, { loops: 1, body });
      const T = timesOf(orderOf(m.id));
      const E = PICNIC_STEPS.enter;
      const pause = T.walk - tripOf(buildCtx(m, s.id, { x: 0, y: 0, heading: 0 }, null, false)).own;
      const sitFrom = m.enter - (E.settle + E.tools + E.dish + E.open + pause + E.sit);
      const problems: string[] = [];
      for (let t = sitFrom; t <= m.enter + m.loop; t += 0.1) {
        const { min, seat } = lowest(run.actor.at(t), body);
        if (min < GROUND.top - 0.004) problems.push(`${lowName} sinks ${(GROUND.top - min).toFixed(3)} m into the blanket at ${t.toFixed(1)}`);
        if (t >= sitFrom + E.sit && seat - GROUND.top > 0.03) problems.push(`floats ${(seat - GROUND.top).toFixed(3)} m over the blanket at ${t.toFixed(1)}`);
      }
      expect(problems.slice(0, 8)).toEqual([]);
    });
});

describe("park buffet: the blanket lies flat on the picnic place", () => {
  for (const s of copiesOf(PICNIC))
    it(s.id, () => {
      const m = PICNICS[0];
      const run = runFor(m, s.id, { loops: 1 });
      const af = run.actor.at(m.enter + 0.5);
      const sheets = af.held.filter((h) => h.kind === "park.blanket");
      // One flat panel, its bottom 1 mm over the mown patch, the blanket's full depth along the ground.
      expect(sheets.length).toBe(1);
      const sh = sheets[0];
      expect(sh.rot![0]).toBeCloseTo(Math.PI / 2, 6);
      expect(sh.at![1]).toBeCloseTo(GROUND.lawn + FLUSH, 9);
      expect((sh.stretch ?? 1) * 1.0).toBeCloseTo(PARK_DIMS.blanket.d, 6);
      // The place's own model under the blanket: its top is the mown patch, below the blanket's bottom.
      const root = placed(stationPlacements().find((p) => p.id === s.id)!);
      root.updateMatrixWorld(true);
      const c = blanketCentre(placeOf(s));
      const box = new THREE.Box3();
      const half = Math.max(PARK_DIMS.blanket.w, PARK_DIMS.blanket.d) / 2;
      let top = -Infinity;
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        box.setFromObject(mesh);
        if (box.max.x < c[0] - half || box.min.x > c[0] + half || box.max.z < c[2] - half || box.min.z > c[2] + half) return;
        top = Math.max(top, box.max.y);
      });
      expect(top).toBeLessThanOrEqual(GROUND.lawn + 1e-6);
      expect(sh.at![1] - top).toBeGreaterThanOrEqual(FLUSH - 1e-6);
    });
});

describe("park buffet: every move has its sounds", () => {
  it("wires the house's sound rules for every picnic and thermos, within the move's phases, from the house sound set", async () => {
    const { MOVE_CUES } = await import("../../src/sfx/rules");
    const { SFX_CATALOGUE } = await import("../../src/sfx/catalogue");
    const ids = new Set(SFX_CATALOGUE.sounds.map((s) => s.id));
    for (const m of [...SERVED.map((x) => move(picnicMove(x))), ...THERMOS_BEVERAGES.map((b) => move(thermosMove(b)))]) {
      const cues = MOVE_CUES[m.id];
      expect(cues?.length, m.id).toBeGreaterThan(0);
      for (const c of cues) {
        for (const s of c.kind === "bed" ? [c.sound] : c.sounds) expect(ids.has(s), `${m.id} ${s}`).toBe(true);
        if (c.kind === "once") expect(c.at, m.id).toBeLessThan(c.when === "enter" ? m.enter : c.when === "exit" ? m.exit : m.loop);
      }
    }
  });
});

// --- eating sitting up ---------------------------------------------------------------------------------------------

// The trunk's forward bend (hips, spine, chest) and the neck's (neck, head) in the drawn pose, over a run's loop.
function flexion(run: ReturnType<typeof runFor>, from: number, to: number): { trunk: [number, number]; neck: [number, number] } {
  const out = { trunk: [Infinity, -Infinity] as [number, number], neck: [Infinity, -Infinity] as [number, number] };
  for (let t = from; t < to; t += 1 / 30) {
    const j = run.actor.at(t).pose.joints;
    const trunk = j.hips[0] + j.spine[0] + j.chest[0];
    const neck = j.neck[0] + j.head[0];
    out.trunk = [Math.min(out.trunk[0], trunk), Math.max(out.trunk[1], trunk)];
    out.neck = [Math.min(out.neck[0], neck), Math.max(out.neck[1], neck)];
  }
  return out;
}

describe("park buffet: the picnic is eaten sitting up, as at the dining table", () => {
  const eat = move("eat");
  const dining = flexion(runFor(eat, itemsFor(eat)[0], { loops: 2 }), eat.enter, eat.enter + eat.loop * 2);
  for (const m of PICNICS)
    it(`${m.id}: the back and the neck stay within the dining table's seated eating range`, () => {
      const got = flexion(runFor(m, copiesOf(PICNIC)[0].id, { loops: 2 }), m.enter, m.enter + m.loop * 2);
      expect(got.trunk[0], "trunk").toBeGreaterThanOrEqual(dining.trunk[0] - 1e-6);
      expect(got.trunk[1], "trunk").toBeLessThanOrEqual(dining.trunk[1] + 1e-6);
      expect(got.neck[0], "neck").toBeGreaterThanOrEqual(dining.neck[0] - 1e-6);
      expect(got.neck[1], "neck").toBeLessThanOrEqual(dining.neck[1] + 1e-6);
    });
});

describe("park buffet: the sitter in the middle of the blanket's near half, the basket beside it, the dish in hand", () => {
  for (const m of PICNICS)
    it(m.id, () => {
      const s = copiesOf(PICNIC)[0];
      const p = placeOf(s);
      const run = runFor(m, s.id, { loops: 1 });
      const meal = orderOf(m.id);
      if (meal.kind !== "picnic") throw new Error("not a picnic");
      const A = PICNIC_AT.blanket;
      const B = PARK_DIMS.blanket;
      for (let t = m.enter; t < m.enter + m.loop; t += 0.2) {
        const af = run.actor.at(t);
        const seat = p.local(af.x, af.y);
        // Centred across the blanket, within its near (stand-side) half.
        expect(Math.abs(seat.x - (A.x0 + B.w / 2)), "across").toBeLessThan(0.05);
        expect(seat.z, "near half").toBeGreaterThan(A.z0 + B.d / 2);
        expect(seat.z, "near half").toBeLessThan(A.z0 + B.d);
        // The basket stands on the blanket at the sitter's side, all of it on the blanket.
        const body = af.held.find((h) => h.kind === "park.basket.body")!;
        const b = p.local(body.at![0], body.at![2]);
        expect(body.at![1]).toBeCloseTo(GROUND.top + FLUSH, 9);
        // Its front toward the sitter (east), its depth across the blanket and its width along it.
        const half = { x: PARK_DIMS.basket.d / 2, z: PARK_DIMS.basket.w / 2 };
        expect(b.x - half.x).toBeGreaterThan(A.x0);
        expect(b.z - half.z).toBeGreaterThan(A.z0);
        expect(b.z + half.z).toBeLessThan(A.z0 + B.d);
        expect(Math.abs(b.z - seat.z), "beside").toBeLessThan(0.25);
        // The dish held in the left hand at the lap: the palm on its edge, the dish over the seat's root, below the chin.
        const dish = af.held.find((h) => /^meal\.[a-z_]+(\.rest)?$/.test(h.kind))!;
        const palm = palmWorld(af, "L");
        expect(gap(palm, dishGrip(meal.meal, af, dish.at!)), "left palm on the dish").toBeLessThan(HELD_REACH);
        expect(dish.at![1] - (GROUND.top + FLUSH), "off the blanket").toBeGreaterThan(0.2);
      }
    });
});

// --- the blanket opening out and folding up ----------------------------------------------------------------------

type Slab = { name: string; box: THREE.Box3; flat: boolean };

function slabs(held: ActorFrame["held"], af: ActorFrame): Slab[] {
  const out: Slab[] = [];
  for (const h of held) {
    if (!/^park\.blanket/.test(h.kind) || h.opacity < 0.001) continue;
    const o = buildProp(h.kind);
    o.applyMatrix4(heldMatrix(af, h));
    o.updateMatrixWorld(true);
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || mesh.name !== "prop.blanket") return;
      const box = new THREE.Box3().setFromObject(mesh);
      // Lying flat (turned a whole number of half turns) or turning about its fold line.
      const q = new THREE.Quaternion();
      mesh.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const flat = h.kind === "park.blanket" || Math.abs(Math.abs(up.y) - 1) < 1e-12;
      out.push({ name: h.kind, box, flat });
    });
  }
  return out;
}

describe("park buffet: the blanket opens out and folds up fold by fold, no face on another", () => {
  const m = PICNICS[0];
  const s = copiesOf(PICNIC)[0];
  const p = placeOf(s);
  const meal = SERVED.find((x) => picnicMove(x) === m.id)!;
  const ctx = buildCtx(m, s.id, { x: 0, y: 0, heading: 0 }, null, false);
  const beats = picnicBeats(meal, ctx);
  const run = runFor(m, s.id, { loops: 1 });
  const exit0 = m.enter + m.loop;

  it("the flat cells tile the spread panel and the folded stack fits inside the bundle", () => {
    const af = run.actor.at(m.enter + 0.5);
    const cells = new THREE.Box3();
    for (const sl of slabs(flatCells(p).map((h) => ({ ...h, rot: [h.rot![0], h.rot![1] - af.heading, h.rot![2]] })), af)) cells.union(sl.box);
    const panel = slabs([{ ...panelHeld(p), rot: [Math.PI / 2, p.north - af.heading, 0] }], af)[0].box;
    for (const k of ["x", "z"] as const) {
      expect(cells.min[k]).toBeCloseTo(panel.min[k], 6);
      expect(cells.max[k]).toBeCloseTo(panel.max[k], 6);
    }
    expect(FOLDED_HEIGHT).toBeLessThan(PARK_DIMS.basket.blanket.h - 0.001);
    expect(24 * FOLD.layer).toBeLessThan(FOLDED_HEIGHT + 1e-9);
  });

  for (const [phase, names, t0] of [
    ["opening", ["place", "u1", "u2", "u3", "u4", "u5", "smooth"], 0],
    ["folding", ["f1", "toWest", "f2", "toNear", "f3", "f4", "f5", "toBundle", "gather"], exit0],
  ] as const)
    it(`${phase}: each fold turns about its line, flat pieces never touch face to face or go under the lawn`, () => {
      const list = phase === "opening" ? beats.enter : beats.exit;
      const span = list.filter((b) => (names as readonly string[]).includes(b.name));
      const turning = new Set<string>();
      const problems: string[] = [];
      for (const b of span)
        for (let t = b.at; t < b.at + b.dur; t += 1 / 30) {
          const af = run.actor.at(t0 + t);
          const sl = slabs(af.held, af);
          if (sl.some((x) => !x.flat)) turning.add(b.name);
          for (const x of sl) if (x.box.min.y < GROUND.lawn - 1e-6) problems.push(`${b.name} ${x.name} under the lawn at ${t.toFixed(2)}`);
          const flat = sl.filter((x) => x.flat);
          for (let i = 0; i < flat.length; i++)
            for (let j = i + 1; j < flat.length; j++) {
              const a = flat[i].box;
              const c = flat[j].box;
              // Lying over each other (more than a millimetre of each other's footprint), not side by side.
              const overlap = Math.min(a.max.x, c.max.x) - Math.max(a.min.x, c.min.x) > 1e-3 && Math.min(a.max.z, c.max.z) - Math.max(a.min.z, c.min.z) > 1e-3;
              if (!overlap) continue;
              for (const [u, v] of [
                [a.max.y, c.max.y],
                [a.min.y, c.min.y],
                [a.max.y, c.min.y],
                [a.min.y, c.max.y],
              ])
                if (Math.abs(u - v) < 2e-4) problems.push(`${b.name} faces meet at ${t.toFixed(2)} (${flat[i].name}, ${flat[j].name})`);
            }
        }
      expect(problems.slice(0, 6)).toEqual([]);
      // Every fold is seen turning: the cloth goes over its fold line, it does not jump.
      for (const n of names.filter((x) => /^[uf]\d$/.test(x))) expect(turning.has(n), n).toBe(true);
    });
});
