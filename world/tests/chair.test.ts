import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { cycleSeconds } from "../src/anim/animations";
import { evaluate, timeline, type SequenceState } from "../src/anim/sequence";
import { TOOL } from "../src/anim/typing";
import { applyPose, poseFor } from "../src/character/pose";
import { buildRig } from "../src/character/rig";
import { buildTypewriter, itemFacing } from "../src/items/typewriter";
import { typewriter, typewriters } from "../src/layout";
import { corners, intersects, meshes, obbOf } from "./obb";

const DEG = Math.PI / 180;

function gap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(d, Math.PI * 2 - d);
}

function scene() {
  const rig = buildRig();
  const tw = buildTypewriter(typewriter, true);
  const world = new THREE.Group();
  world.add(rig.root, tw.group, tw.chair);
  const set = (s: SequenceState) => {
    rig.root.position.set(s.x, 0, s.y);
    rig.root.rotation.y = s.heading;
    applyPose(rig, poseFor(s));
    tw.update(s);
    world.updateMatrixWorld(true);
  };
  const part = (name: string) => tw.chair.getObjectByName(name) as THREE.Mesh;
  return { rig, tw, set, part };
}

const opts = { reducedMotion: false };
const tl = timeline(opts);
const end = tl.sitEnd + cycleSeconds(TOOL) * 3;
const samples: number[] = [];
for (let f = 0; f <= Math.ceil(end * 30); f++) samples.push(f / 30);

describe("chair and seated character", () => {
  it("faces exactly where the character faces whenever he is seated", () => {
    const { set, tw } = scene();
    let seated = 0;
    for (const t of samples) {
      const s = evaluate(t, opts);
      if (s.sit < 1) continue;
      set(s);
      seated++;
      expect(gap(tw.chair.rotation.y + Math.PI, s.heading)).toBeLessThan(2 * DEG);
    }
    expect(seated).toBeGreaterThan(200);
  });

  it("keeps the backrest behind the hips with at least 2 cm of air", () => {
    const { set, rig, part } = scene();
    const pelvis = rig.joints.hips.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh;
    for (const t of samples) {
      const s = evaluate(t, opts);
      if (s.phase !== "working") continue;
      set(s);
      const facing = new THREE.Vector3(Math.sin(s.heading), 0, Math.cos(s.heading));
      const root = rig.root.position;
      const behind = (p: THREE.Vector3) => -p.clone().sub(root).dot(facing);
      const hipsBack = Math.max(...corners(obbOf(pelvis)).map(behind));
      const backFront = Math.min(...["chair.backrest", "chair.backpad"].flatMap((n) => corners(obbOf(part(n))).map(behind)));
      expect(backFront - hipsBack, `t=${t}`).toBeGreaterThanOrEqual(0.02);
    }
  });

  it("never lets the body pass through the seat or the backrest over the whole sequence", () => {
    const { set, rig, part } = scene();
    const body = meshes(rig.root);
    const chairParts = ["chair.seat", "chair.cushion", "chair.backrest", "chair.backpad"].map(part);
    expect(chairParts.every(Boolean)).toBe(true);
    const hits: string[] = [];
    for (const t of samples) {
      set(evaluate(t, opts));
      const boxes = chairParts.map((m) => ({ name: m.name, obb: obbOf(m) }));
      for (const m of body) {
        const o = obbOf(m);
        for (const c of boxes) if (intersects(o, c.obb)) hits.push(`t=${t.toFixed(3)} ${m.parent?.name}/${c.name}`);
      }
    }
    expect(hits.slice(0, 10)).toEqual([]);
  });

  it("sits the pelvis on the seat with the base centred under it", () => {
    const { set, rig, part, tw } = scene();
    set(evaluate(tl.sitEnd + 1, opts));
    const seat = obbOf(part("chair.cushion"));
    const pelvis = obbOf(rig.joints.hips.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh);
    const seatTop = Math.max(...corners(seat).map((c) => c.y));
    const pelvisBottom = Math.min(...corners(pelvis).map((c) => c.y));
    expect(pelvisBottom - seatTop).toBeGreaterThan(0);
    expect(pelvisBottom - seatTop).toBeLessThan(0.03);
    const flat = (v: THREE.Vector3) => new THREE.Vector2(v.x, v.z);
    expect(flat(pelvis.center).distanceTo(flat(seat.center))).toBeLessThan(0.06);
    const column = new THREE.Vector3();
    tw.chair.getWorldPosition(column);
    expect(flat(column).distanceTo(flat(seat.center))).toBeLessThan(1e-6);
  });
});

describe("item orientation", () => {
  it("turns every typewriter desk toward the person who uses it", () => {
    for (const item of typewriters) {
      const tw = buildTypewriter(item, item.id === typewriter.id);
      tw.group.updateMatrixWorld(true);
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(tw.group.quaternion);
      const toUser = new THREE.Vector3(item.stand.x - item.lookAt.x, 0, item.stand.y - item.lookAt.y).normalize();
      expect(gap(Math.atan2(front.x, front.z), Math.atan2(toUser.x, toUser.z))).toBeLessThan(1 * DEG);
      expect(gap(itemFacing(item) + Math.PI, item.look)).toBeLessThan(1e-9);
      const keys = tw.group.getObjectByName("typewriter")!;
      const k = new THREE.Vector3();
      keys.getWorldPosition(k);
      const kf = new THREE.Vector3(0, 0, 1).transformDirection(keys.matrixWorld);
      expect(kf.dot(toUser)).toBeGreaterThan(0.999);
    }
  });

  it("matches the look direction from ev-yerlesimi.json for the seated pose and the parked chairs", () => {
    for (const item of typewriters) {
      const look = Math.atan2(item.lookAt.x - item.stand.x, item.lookAt.y - item.stand.y);
      const poseLook = Math.atan2(item.poseLookAt.x - item.pose.x, item.poseLookAt.y - item.pose.y);
      expect(gap(item.look, look)).toBeLessThan(1e-9);
      expect(gap(item.pose_look, poseLook)).toBeLessThan(1e-9);
      const tw = buildTypewriter(item, false);
      tw.update(null);
      expect(gap(tw.chair.rotation.y + Math.PI, item.pose_look)).toBeLessThan(2 * DEG);
    }
    const s = evaluate(tl.sitEnd + 2, opts);
    expect(gap(s.heading, typewriter.pose_look)).toBeLessThan(1e-9);
  });
});
