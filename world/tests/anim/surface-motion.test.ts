import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { forwardOf } from "../../src/layout";
import { rootMatrix } from "../../src/anim/frame";
import { TREAD, beltTravel } from "../../src/anim/kits/private/gym";
import { MAIL_MOVES } from "../../src/anim/kits/review/mail";
import { palmWorld } from "../../src/fx/held";
import { TURNTABLE_SPIN } from "../../src/items/salon";
import { buildModel } from "../../src/items/catalog";
import { spot } from "../../src/anim/spots";
import { loopAt, part, parts, snap, type Snap } from "./beat";
import { runFor } from "./harness";
import { move } from "../../src/anim/kits";

const DT = 0.02;
const BODIES = ["male", "female"] as const;

function worldOf(o: THREE.Object3D): THREE.Vector3 {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
}

function worldQuat(o: THREE.Object3D): THREE.Quaternion {
  o.updateWorldMatrix(true, false);
  return new THREE.Quaternion().setFromRotationMatrix(o.matrixWorld);
}

function turnAbout(a: THREE.Quaternion, b: THREE.Quaternion, axis: THREE.Vector3): number {
  const d = b.clone().multiply(a.clone().invert());
  const s = d.w < 0 ? -1 : 1;
  return 2 * Math.atan2(s * new THREE.Vector3(d.x, d.y, d.z).dot(axis), s * d.w);
}

function handQuat(s: Snap): THREE.Quaternion {
  const m = rootMatrix(s.af.x, s.af.y, s.af.heading, s.af.rootY).multiply(s.af.skeleton["hand.R"]);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

describe("animated surfaces move the way the actor drives them", () => {
  for (const body of BODIES)
    it(`the treadmill belt runs from the console toward the rear under the ${body} runner's feet`, () => {
      const t = loopAt("exercise.treadmill", 0.4);
      const a = snap("exercise.treadmill", t, { body });
      const f = forwardOf(a.af.heading);
      const console = worldOf(part(a, "tread.console")!);
      expect((console.x - a.af.x) * f.x + (console.z - a.af.y) * f.y).toBeGreaterThan(0);
      const along = (s: Snap) => parts(s, "fx.tread.stripe").map((m) => {
        const p = worldOf(m);
        return p.x * f.x + p.z * f.y;
      });
      const pa = along(a);
      const pb = along(snap("exercise.treadmill", t + DT, { body }));
      const steps = pa.map((p, i) => pb[i] - p).filter((d) => Math.abs(d) < TREAD.speed * DT * 2);
      expect(steps.length).toBeGreaterThan(0);
      for (const d of steps) expect(d).toBeCloseTo(-TREAD.speed * DT, 3);
    });

  it("the treadmill belt keeps running toward the rear as it slows to a stop", () => {
    const stop = TREAD.exit * TREAD.exitMarks[1];
    let prev = beltTravel({ phase: "loop", t: TREAD.loop, time: 10 });
    for (let t = 0; t <= stop + DT; t += DT / 4) {
      const now = beltTravel({ phase: "exit", t, time: 10 + t });
      expect(now).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = now;
    }
    expect(beltTravel({ phase: "exit", t: stop + 1, time: 11 + stop })).toBeCloseTo(beltTravel({ phase: "exit", t: stop, time: 10 + stop }), 9);
  });

  for (const body of BODIES)
    it(`the ${body} runner's legs run forward: the knee folds while the thigh swings forward`, () => {
      const m = move("exercise.treadmill");
      const run = runFor(m, "treadmill_1", { body });
      const rows: { forward: number; shin: number }[] = [];
      for (let t = m.enter; t < m.enter + m.loop; t += DT) {
        const a = run.actor.at(t).pose.joints;
        const b = run.actor.at(t + DT).pose.joints;
        for (const side of ["L", "R"] as const) rows.push({ forward: a[`thigh.${side}`][0] - b[`thigh.${side}`][0], shin: a[`shin.${side}`][0] });
      }
      const mean = rows.reduce((x, r) => x + r.shin, 0) / rows.length;
      const fold = rows.reduce((x, r) => x + r.forward * (r.shin - mean), 0);
      expect(fold).toBeGreaterThan(0);
    });

  it("the record turns clockwise seen from above while the music plays, and so does the idle platter", () => {
    expect(TURNTABLE_SPIN).toBeLessThan(0);
    const model = buildModel(spot("music_player_1").place);
    const rec = model.getObjectByName("turntable.record")!;
    expect(rec.userData.spin).toBe(TURNTABLE_SPIN);
    const t = loopAt("listen_music", 0.5);
    const a = part(snap("listen_music", t), "turntable.record")!.rotation.y;
    const b = part(snap("listen_music", t + DT), "turntable.record")!.rotation.y;
    expect(b - a).toBeLessThan(0);
  });

  for (const body of BODIES)
    it(`the planet's near face follows the ${body} hand that pushes it`, () => {
      const P = move("planet").loop;
      let checked = 0;
      for (const k of [1.0, 1.1, 1.2, 1.3, 1.4]) {
        const t = loopAt("planet", k / P);
        const a = snap("planet", t, { body });
        const ha = palmWorld(a.af, "R");
        const axis = part(a, "planet.axis")!;
        axis.updateWorldMatrix(true, false);
        const local = axis.worldToLocal(ha.clone());
        const b = snap("planet", t + DT, { body });
        const hb = palmWorld(b.af, "R");
        const axisB = part(b, "planet.axis")!;
        axisB.updateWorldMatrix(true, false);
        const moved = local.clone().applyMatrix4(axisB.matrixWorld);
        const surface = new THREE.Vector3(moved.x - ha.x, 0, moved.z - ha.z);
        const hand = new THREE.Vector3(hb.x - ha.x, 0, hb.z - ha.z);
        if (surface.length() < 1e-4 || hand.length() < 1e-4) continue;
        expect(surface.dot(hand)).toBeGreaterThan(0);
        checked++;
      }
      expect(checked).toBeGreaterThan(0);
    });

  it("the swivel chair turns the same way as the engram sitting in it", () => {
    let checked = 0;
    for (const k of [0.3, 0.45, 0.6]) {
      const t = loopAt("spin", k);
      const a = snap("spin", t);
      const ra = a.live!.model.rotation.y;
      const b = snap("spin", t + DT);
      const chair = b.live!.model.rotation.y - ra;
      const heading = Math.atan2(Math.sin(b.af.heading - a.af.heading), Math.cos(b.af.heading - a.af.heading));
      if (Math.abs(chair) < 1e-4) continue;
      expect(Math.sign(heading)).toBe(Math.sign(chair));
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  for (const body of BODIES)
    it(`the mail dial turns the way the ${body} hand twists it`, () => {
      const S = MAIL_MOVES.search;
      const stroke = (S.run[1] - S.run[0]) / S.strokes;
      const t1 = loopAt("received_search", 0) + S.run[0] + stroke * 0.1;
      const t2 = t1 + stroke * 0.35;
      const a = snap("received_search", t1, { body });
      const qa = worldQuat(part(a, "fx.dial")!);
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(qa).normalize();
      const ha = handQuat(a);
      const b = snap("received_search", t2, { body });
      const qb = worldQuat(part(b, "fx.dial")!);
      const dial = turnAbout(qa, qb, normal);
      const hand = turnAbout(ha, handQuat(b), normal);
      expect(Math.abs(dial)).toBeGreaterThan(0.05);
      expect(Math.sign(hand)).toBe(Math.sign(dial));
    });
});
