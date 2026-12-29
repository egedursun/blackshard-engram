import "./fixture";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { LEAVE_SECONDS, SETTLE_SECONDS, TOWEL_ROLL, TOWEL_TRIP, plajTowel, towelWalks } from "../../src/anim/kits/plaj/towel";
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
