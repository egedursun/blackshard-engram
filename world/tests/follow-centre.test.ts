import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../src/anim/actor";
import { move } from "../src/anim/kits";
import { applyPose } from "../src/character/pose";
import { buildRig } from "../src/character/rig";
import { BODIES, lookFor, type BodyType } from "../src/character/outfit";
import { followStep, liftStep, makeLift, makePace, paceStep, rigCentre, solvedCentre } from "../src/live/follow";
import { FOLLOW_WIDTH, ISO, MIN_WIDTH, SCREEN_RIGHT, SCREEN_UP, blendToHouse } from "../src/scene/camera";
import { itemsFor, runFor } from "./anim/harness";

const ASPECT = 16 / 10;
const WIDTHS = [MIN_WIDTH, 4, 8, FOLLOW_WIDTH];
const OFF_CENTRE = 0.035;
const STRIDE_SWAY = 0.07;
const STEADY = 0.005;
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
  const lift = liftStep(makeLift(), af, centre, makePace(), 0, true);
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

  it("walking holds the view steady on the engram without a bob from the stride", () => {
    const target = new THREE.Vector3();
    const lift = makeLift();
    const pace = makePace();
    const dt = 1 / 60;
    const lo = new THREE.Vector2(Infinity, Infinity);
    const hi = new THREE.Vector2(-Infinity, -Infinity);
    const walker = stroll();
    for (let i = 0; i <= 7 * 60; i++) {
      const af = walker.at(i * dt);
      paceStep(pace, af, dt, i === 0);
      followStep(target, af, dt, i === 0);
      liftStep(lift, af, solvedCentre(af), pace, dt, i === 0);
      if (i < 2 * 60 || i > 6 * 60) continue;
      const off = target.clone().add(lift.at).sub(followStep(new THREE.Vector3(), af, 0, true));
      const p = new THREE.Vector2(off.dot(SCREEN_RIGHT), off.dot(SCREEN_UP));
      lo.min(p);
      hi.max(p);
    }
    const sway = hi.sub(lo);
    expect(sway.x / MIN_WIDTH).toBeLessThan(STEADY);
    expect(sway.y / (MIN_WIDTH / ASPECT)).toBeLessThan(STEADY);
  });

  it("the smooth follow keeps a walking engram centred instead of trailing it, and settles where it stops", () => {
    const walker = stroll();
    const rig = posed(walker.at(0), "male");
    const target = new THREE.Vector3();
    const lift = makeLift();
    const pace = makePace();
    const dt = 1 / 60;
    const walking = new THREE.Vector2();
    let samples = 0;
    let widest = 0;
    let stopped = 0;
    for (let i = 0; i <= 11 * 60; i++) {
      const t = i * dt;
      const af = walker.at(t);
      const snap = i === 0;
      paceStep(pace, af, dt, snap);
      followStep(target, af, dt, snap);
      liftStep(lift, af, solvedCentre(af), pace, dt, snap);
      if (i % 10 !== 0 || t < 2 || (t > 7 && t < 9.5)) continue;
      const moved = posed(af, "male");
      rig.root.copy(moved.root, true);
      const mid = silhouetteMid(moved.root, camera(target.clone().add(lift.at), MIN_WIDTH));
      const off = Math.hypot(mid.x, mid.y);
      if (t > 7) stopped = Math.max(stopped, off);
      else {
        walking.add(mid);
        samples++;
        widest = Math.max(widest, off);
      }
    }
    expect(walking.divideScalar(samples).length()).toBeLessThan(OFF_CENTRE);
    expect(widest).toBeLessThan(STRIDE_SWAY);
    expect(stopped).toBeLessThan(OFF_CENTRE);
  });
});

function stroll(): Actor {
  const walker = new Actor({ start: { x: 10, y: 10, heading: 0 } });
  walker.push({ type: "actor_move", start: 0, duration: 8, path: [{ x: 10, y: 10 }, { x: 26, y: 10 }] });
  return walker;
}
