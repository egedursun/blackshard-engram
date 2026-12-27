import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../src/anim/actor";
import { move } from "../src/anim/kits";
import { applyPose } from "../src/character/pose";
import { buildRig } from "../src/character/rig";
import { BODIES, lookFor, type BodyType } from "../src/character/outfit";
import { followStep, liftStep, rigCentre, solvedCentre } from "../src/live/follow";
import { FOLLOW_WIDTH, ISO, MIN_WIDTH, blendToHouse } from "../src/scene/camera";
import { itemsFor, runFor } from "./anim/harness";

const ASPECT = 16 / 10;
const WIDTHS = [MIN_WIDTH, 4, 8, FOLLOW_WIDTH];
const OFF_CENTRE = 0.035;
const FAR_HOUSE = { target: new THREE.Vector3(30, 0.8, 20), width: 60 };

function posed(af: ActorFrame, body: BodyType) {
  const rig = buildRig(lookFor(body));
  rig.root.position.set(af.x, af.rootY, af.y);
  rig.root.rotation.y = af.heading;
  applyPose(rig, af.pose);
  rig.root.updateMatrixWorld(true);
  return rig;
}

function camera(target: THREE.Vector3, width: number): THREE.OrthographicCamera {
  const h = width / ASPECT;
  const cam = new THREE.OrthographicCamera(-width / 2, width / 2, h / 2, -h / 2, 0.1, 400);
  cam.position.copy(target).addScaledVector(ISO, 60);
  cam.up.set(0, 1, 0);
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
  return cam;
}

function silhouetteMid(root: THREE.Object3D, cam: THREE.OrthographicCamera): THREE.Vector2 {
  const lo = new THREE.Vector2(Infinity, Infinity);
  const hi = new THREE.Vector2(-Infinity, -Infinity);
  const v = new THREE.Vector3();
  const p2 = new THREE.Vector2();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).project(cam);
      p2.set(v.x, v.y);
      lo.min(p2);
      hi.max(p2);
    }
  });
  return lo.add(hi).multiplyScalar(0.25);
}

function framed(af: ActorFrame, centre: THREE.Vector3, width: number): THREE.Vector3 {
  const target = followStep(new THREE.Vector3(), af, 0, true);
  const lift = liftStep(new THREE.Vector3(), af, centre, 0, true);
  return blendToHouse({ target: target.add(lift), width }, FAR_HOUSE);
}

function poses(body: BodyType): [string, ActorFrame][] {
  const out: [string, ActorFrame][] = [["standing", new Actor({ start: { x: 10, y: 10, heading: 0.7 }, body }).at(1)]];
  const walker = new Actor({ start: { x: 10, y: 10, heading: 0 }, body });
  walker.push({ type: "actor_move", start: 0, duration: 8, path: [{ x: 10, y: 10 }, { x: 18, y: 10 }] });
  for (const t of [2, 2.2, 2.4, 2.6, 2.8]) out.push([`walking at ${t}s`, walker.at(t)]);
  for (const [id, label] of [["artifact_view.typewriter", "typing at the typewriter"], ["read", "sitting in the reading chair"], ["sit_brief.sofa", "sitting on the sofa"], ["sleep", "lying in bed"]]) {
    const m = move(id);
    out.push([label, runFor(m, itemsFor(m)[0], { body }).actor.at(m.enter + m.loop * 0.4)]);
  }
  return out;
}

describe("the follow camera puts the body's visual centre at the centre of the view", () => {
  for (const body of BODIES)
    for (const [name, af] of poses(body))
      it(`${body}, ${name}, at every zoom`, () => {
        const rig = posed(af, body);
        for (const width of WIDTHS) {
          const mid = silhouetteMid(rig.root, camera(framed(af, solvedCentre(af), width), width));
          expect(Math.abs(mid.x), `x at width ${width}`).toBeLessThan(OFF_CENTRE);
          expect(Math.abs(mid.y), `y at width ${width}`).toBeLessThan(OFF_CENTRE);
        }
      });

  it("the posed rig and the solved frame give the same centre", () => {
    for (const [, af] of poses("male")) expect(rigCentre(posed(af, "male")).distanceTo(solvedCentre(af))).toBeLessThan(1e-6);
  });

  it("framing the feet, as before, sits the body well above the centre when zoomed in", () => {
    const af = poses("male")[0][1];
    const feet = followStep(new THREE.Vector3(), af, 0, true);
    const mid = silhouetteMid(posed(af, "male").root, camera(feet, 5));
    expect(mid.y).toBeGreaterThan(0.1);
  });

  it("walking keeps the lift steady frame to frame", () => {
    const walker = new Actor({ start: { x: 10, y: 10, heading: 0 } });
    walker.push({ type: "actor_move", start: 0, duration: 8, path: [{ x: 10, y: 10 }, { x: 18, y: 10 }] });
    const lift = new THREE.Vector3();
    const dt = 1 / 60;
    let prev: THREE.Vector3 | null = null;
    let worst = 0;
    for (let t = 1; t < 6; t += dt) {
      const af = walker.at(t);
      liftStep(lift, af, solvedCentre(af), dt, t === 1);
      if (prev) worst = Math.max(worst, lift.distanceTo(prev));
      prev = lift.clone();
    }
    expect(worst).toBeLessThan((MIN_WIDTH / ASPECT) * 0.002);
  });
});
