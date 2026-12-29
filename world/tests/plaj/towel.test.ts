import "./fixture";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HAIR_REST, LEAVE_SECONDS, SETTLE, SETTLE_SECONDS, TOWEL_PANEL, TOWEL_ROLL, TOWEL_TRIP, plajTowel, towelUndoSeconds, towelWalks } from "../../src/anim/kits/plaj/towel";
import { TURN_BACK, route, sourceOf } from "../../src/anim/kits/plaj/trip";
import { copiesOf, spot } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { BODIES, HAIR_STYLES, lookFor } from "../../src/character/outfit";
import { PLAJ_CONTACT as C } from "../../src/station/plaj/contact";
import { runFor } from "../anim/harness";

const T = C.towel;
const TOP = C.ground + T.t;
const ROLL_TOP = C.ground + T.roll.side;
// The roll's span along the towel when fully rolled (towel frame z), and how close the skull rests on it.
const ROLL_Z: [number, number] = [-T.len / 2 + T.roll.len - T.roll.side, -T.len / 2 + T.roll.len];
const PALM = 0.07;
// How far a bare or short-haired skull rests into the soft roll (the measured 1.02 cm, a short-haired male head) and
// how far it may stand above its top.
const SKULL = { into: 0.0102, above: 0.005 };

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

  // Lying, on every body and hair style across the whole loop: no head or hair vertex goes into the sand or the flat
  // towel, except long hair under the upper back within HAIR_REST.under; into the rolled pillow by at most
  // HAIR_REST.roll; and every bare or short-haired skull rests on the roll's top, at most SKULL.into into it and never
  // more than SKULL.above above it.
  it("lies with the head on the rolled pillow, hair into nothing but the pillow and under the back, within bounds", () => {
    const s = spot("plaj_towel_1");
    const c = Math.cos(s.place.yaw);
    const n = Math.sin(s.place.yaw);
    const problems: string[] = [];
    const U = HAIR_REST.under;
    for (const body of BODIES) {
      const run = runFor(plajTowel, "plaj_towel_1", { body });
      for (const style of HAIR_STYLES) {
        const base = lookFor(body);
        const rig = buildRig({ ...base, outfit: { ...base.outfit, hair: { ...base.outfit.hair, style } } });
        let skull = Infinity;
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
              const across = Math.abs(x) <= T.w / 2;
              const where = `${body} ${style} ${name} at ${t.toFixed(1)} (x ${x.toFixed(2)}, z ${z.toFixed(2)})`;
              if (across && z >= ROLL_Z[0] && z <= ROLL_Z[1]) {
                if (ROLL_TOP - v.y > HAIR_REST.roll + 1e-4) problems.push(`${where}: ${(ROLL_TOP - v.y).toFixed(3)} m into the roll`);
                if (name === "head") skull = Math.min(skull, v.y);
              } else if (across && z > ROLL_Z[1] && z <= T.len / 2) {
                const into = TOP - v.y;
                if (into <= 1e-4) continue;
                const under = name !== "head" && Math.abs(x) <= U.x && z >= U.z[0] && z <= U.z[1];
                if (!under || into > U.depth) problems.push(`${where}: ${into.toFixed(4)} m into the flat towel`);
              } else if (v.y < C.ground - 1e-4) problems.push(`${where}: ${(C.ground - v.y).toFixed(3)} m into the sand`);
            }
          });
        }
        if (["bald", "short", "bun"].includes(style) && !(skull >= ROLL_TOP - SKULL.into - 1e-4 && skull <= ROLL_TOP + SKULL.above)) problems.push(`${body} ${style}: the skull's lowest point is ${(skull - ROLL_TOP).toFixed(4)} m from the roll's top`);
      }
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
