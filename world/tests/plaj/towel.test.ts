import "./fixture";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { LEAVE_SECONDS, SETTLE, SETTLE_SECONDS, TOWEL_PANEL, TOWEL_ROLL, TOWEL_TRIP, plajTowel, towelUndoSeconds, towelWalks } from "../../src/anim/kits/plaj/towel";
import { TURN_BACK, route, sourceOf } from "../../src/anim/kits/plaj/trip";
import { copiesOf, spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { BODIES, lookFor } from "../../src/character/outfit";
import { PLAJ_CONTACT as C } from "../../src/station/plaj/contact";
import { runFor } from "../anim/harness";

const T = C.towel;
const TOP = C.ground + T.t;
const ROLL_TOP = C.ground + T.roll.side;
// The roll's span along the towel when fully rolled (towel frame z), and how close the skull rests on it.
const ROLL_Z: [number, number] = [-T.len / 2 + T.roll.len - T.roll.side, -T.len / 2 + T.roll.len];
const REST = 0.015;
const PALM = 0.07;

describe("the towel on the sand", () => {
  it("lasts as its trip says: the settle and the leave are their stages' own lengths", () => {
    expect(TOWEL_TRIP.settle).toBeCloseTo(SETTLE_SECONDS, 6);
    expect(TOWEL_TRIP.leave).toBeCloseTo(LEAVE_SECONDS, 6);
  });

  it("walks round the towel at a stroll at every towel place: no walk hurries", () => {
    const over: string[] = [];
    for (const s of copiesOf("plaj_towel"))
      for (const w of towelWalks(s)) if (w.seconds > w.budget) over.push(`${s.id} ${w.stage}: ${w.seconds.toFixed(2)} s in ${w.budget.toFixed(2)} s`);
    expect(over).toEqual([]);
  });

  // Lying, the head and hair never go into the towel or the sand, and the back of the head rests on the roll.
  it("lies with the head on the rolled pillow, nothing of the head or hair in the towel or the sand", () => {
    const s = spot("plaj_towel_1");
    const c = Math.cos(s.place.yaw);
    const n = Math.sin(s.place.yaw);
    const problems: string[] = [];
    for (const body of BODIES) {
      const run = runFor(plajTowel, "plaj_towel_1", { body });
      const rig = buildRig(lookFor(body));
      let lowestOnRoll = Infinity;
      for (let t = plajTowel.enter + 0.5; t < plajTowel.enter + plajTowel.loop; t += 0.5) {
        const af = run.actor.at(t);
        rig.root.position.set(af.x, af.rootY, af.y);
        rig.root.rotation.y = af.heading;
        applyPose(rig, af.pose);
        rig.root.updateMatrixWorld(true);
        rig.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const name = mesh.parent?.name ?? "";
          if (!mesh.isMesh || !/^(head|body\.hair\.)/.test(name)) return;
          const pos = mesh.geometry.getAttribute("position");
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            const dx = v.x - s.place.x;
            const dz = v.z - s.place.z;
            const x = dx * c - dz * n;
            const z = dx * n + dz * c;
            const onTowel = Math.abs(x) <= T.w / 2 && Math.abs(z) <= T.len / 2;
            const floor = onTowel ? TOP : C.ground;
            if (v.y < floor - 1e-3) problems.push(`${body} ${name} at ${t.toFixed(1)}: ${(floor - v.y).toFixed(3)} m into the ${onTowel ? "towel" : "sand"}`);
            if (name === "head" && onTowel && z >= ROLL_Z[0] && z <= ROLL_Z[1]) lowestOnRoll = Math.min(lowestOnRoll, v.y);
          }
        });
      }
      if (body === "male" && !(lowestOnRoll <= ROLL_TOP + REST)) problems.push(`${body}: the head rests ${(lowestOnRoll - ROLL_TOP).toFixed(3)} m above the roll`);
    }
    expect([...new Set(problems)].slice(0, 12)).toEqual([]);
  });

  // The pillow is rolled and unrolled only by the hands: whenever the roll's state changes from one frame to the
  // next, both hands are on its top.
  it("rolls and unrolls the pillow with both hands on it", () => {
    const run = runFor(plajTowel, "plaj_towel_1", { loops: 1 });
    const s = spot("plaj_towel_1");
    const problems: string[] = [];
    let prev: number | null = null;
    for (let t = 0; t < run.end; t += 1 / 30) {
      const af = run.actor.at(t);
      const roll = af.frame.held.find((h) => h.kind === TOWEL_ROLL)?.pose ?? 0;
      if (prev !== null && Math.round(roll) !== Math.round(prev)) {
        for (const side of ["L", "R"] as const) {
          const h = af.frame.hands[side];
          const local = h ? (() => { const dx = h.p[0] - s.place.x; const dz = h.p[2] - s.place.z; return dx * Math.sin(s.place.yaw) + dz * Math.cos(s.place.yaw); })() : NaN;
          if (!h || h.w < 0.99 || !(local > -T.len / 2 - 0.02 && local < ROLL_Z[1] + 0.02)) problems.push(`${t.toFixed(2)}: the roll turns without the ${side} hand on it`);
        }
      }
      prev = roll;
    }
    expect(problems.slice(0, 6)).toEqual([]);
  });
});

// A stop while laying the towel out, at every stage of it: whatever is moving is finished the way it was going, the
// towel is folded up from wherever it had got and put back on the shelf within the exit the server reserves, and no
// panel of it ever rises unless a hand is on it.
describe("the towel folded up after a stop while laying it out", () => {
  const settleStart = plajTowel.enter - TOWEL_TRIP.settle;
  const stops: [string, number][] = [];
  let at = 0;
  for (const st of SETTLE) {
    for (const k of st.name.startsWith("open") ? [0.4, 0.9] : [0.5]) stops.push([`${st.name} at ${k}`, settleStart + at + st.dur * k]);
    at += st.dur;
  }
  for (const [label, stop] of stops)
    it(`stopped in ${label}: folds it up by hand and puts it back in time`, () => {
      const problems: string[] = [];
      for (const s of copiesOf("plaj_towel")) {
        const src = sourceOf(TOWEL_TRIP, s);
        const q = (stop - settleStart) / TOWEL_TRIP.settle;
        const need = towelUndoSeconds(q, s) + TURN_BACK + route(s.stand, src.stand).seconds + TOWEL_TRIP.put;
        if (need > plajTowel.exit + 1e-6) problems.push(`${s.id}: the fold-up needs ${need.toFixed(2)} s of a ${plajTowel.exit} s exit`);
      }
      const run = runFor(plajTowel, "plaj_towel_1", { stop });
      let prev: Map<string, number> | null = null;
      for (let t = stop; t < run.end; t += 1 / 30) {
        const af = run.actor.at(t);
        const panels = af.frame.held.filter((h) => h.kind === TOWEL_PANEL || h.kind === TOWEL_ROLL);
        const now = new Map<string, number>();
        panels.forEach((h, i) => now.set(`${i}`, h.at?.[1] ?? 0));
        if (prev && panels.length === prev.size)
          panels.forEach((h, i) => {
            const was = prev!.get(`${i}`)!;
            const y = h.at?.[1] ?? 0;
            if (y <= was + 0.001 || !h.at) return;
            // A hand is on the panel when its point lies on the panel's quarter of the towel (within a palm).
            const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(h.rot?.[0] ?? 0, af.heading + (h.rot?.[1] ?? 0), 0, "YXZ")).invert();
            const hands = (["L", "R"] as const).map((sd) => af.frame.hands[sd]).filter((x) => x && x.w > 0.99);
            const near = hands.some((x) => {
              const v = new THREE.Vector3(x!.p[0] - h.at![0], x!.p[1] - h.at![1], x!.p[2] - h.at![2]).applyQuaternion(q);
              const dx = Math.max(0, Math.abs(v.x) - T.w / 2);
              const dz = Math.max(0, Math.abs(v.z) - T.len / 8);
              return Math.hypot(dx, v.y, dz) < PALM;
            });
            if (!near) problems.push(`${t.toFixed(2)}: panel ${i} rises with no hand on it`);
          });
        prev = now;
      }
      const last = run.actor.at(run.end - 0.05);
      if (last.frame.held.some((h) => h.kind === TOWEL_PANEL || h.kind === TOWEL_ROLL)) problems.push("the towel is still out at the end of the exit");
      expect([...new Set(problems)].slice(0, 6)).toEqual([]);
    });
});
