import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildTypewriter } from "../src/items/typewriter";
import { roomRect, typewriter, typewriters, type Item } from "../src/layout";
import { buildRoom } from "../src/scene/room";
import { corners, intersects, obbOf, solids } from "./obb";

const DEG = Math.PI / 180;

function gap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(d, Math.PI * 2 - d);
}

function userFacing(item: Item): THREE.Vector3 {
  return new THREE.Vector3(Math.sin(item.pose_look), 0, Math.cos(item.pose_look));
}

function built(item: Item, active: boolean) {
  const tw = buildTypewriter(item, active);
  tw.update(null);
  const world = new THREE.Group();
  world.add(tw.group, tw.chair);
  world.updateMatrixWorld(true);
  return tw;
}

describe("parked chairs", () => {
  const parked = typewriters.filter((t) => t.id !== typewriter.id);

  it("face their desk exactly like a seated user would", () => {
    expect(parked).toHaveLength(3);
    for (const item of parked) {
      const tw = built(item, false);
      const seatFront = new THREE.Vector3(0, 0, -1).applyQuaternion(tw.chair.quaternion);
      expect(gap(Math.atan2(seatFront.x, seatFront.z), item.pose_look), item.id).toBeLessThan(2 * DEG);
    }
  });

  it("are tucked in with the seat front a little under the desk edge", () => {
    for (const item of parked) {
      const tw = built(item, false);
      const f = userFacing(item);
      const seat = tw.chair.getObjectByName("chair.seat") as THREE.Mesh;
      const seatFront = Math.max(...corners(obbOf(seat)).map((c) => c.dot(f)));
      const top = tw.group.getObjectByName("desk.top") as THREE.Mesh;
      const deskEdge = Math.min(...corners(obbOf(top)).map((c) => c.dot(f)));
      const under = seatFront - deskEdge;
      expect(under, item.id).toBeGreaterThan(0.03);
      expect(under, item.id).toBeLessThan(0.15);
      const chairBoxes = solids(tw.chair).flatMap((s) => s.obbs());
      const desk = solids(tw.group).flatMap((s) => s.obbs());
      expect(chairBoxes.some((c) => desk.some((d) => intersects(c, d))), item.id).toBe(false);
    }
  });
});

describe("item angles", () => {
  it("aims every lamp at its typewriter", () => {
    for (const item of typewriters) {
      const tw = built(item, item.id === typewriter.id);
      const head = tw.group.getObjectByName("lamp.head")!;
      const machine = tw.group.getObjectByName("typewriter")!;
      const from = head.getWorldPosition(new THREE.Vector3());
      const to = machine.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
      const axis = new THREE.Vector3(0, 0, 1).transformDirection(head.matrixWorld);
      expect(axis.angleTo(to), item.id).toBeLessThan(12 * DEG);
      expect(axis.y).toBeLessThan(-0.3);
    }
  });

  it("turns the paper toward the typist and lays the platen across the desk", () => {
    for (const item of typewriters) {
      const tw = built(item, item.id === typewriter.id);
      const toUser = userFacing(item).negate();
      const paper = tw.group.getObjectByName("typewriter.paper")!;
      const n = new THREE.Vector3(0, 0, 1).transformDirection(paper.matrixWorld);
      expect(n.dot(toUser), item.id).toBeGreaterThan(0.95);
      expect(n.y).toBeGreaterThan(0);
      const platen = tw.group.getObjectByName("typewriter.platen")!;
      const a = new THREE.Vector3(0, 1, 0).transformDirection(platen.matrixWorld);
      expect(Math.abs(a.dot(toUser)), item.id).toBeLessThan(1e-6);
      expect(Math.abs(a.y)).toBeLessThan(1e-6);
    }
  });
});

describe("decor", () => {
  it("stays inside the Atölye, off the walls and clear of every typewriter set", () => {
    const room = buildRoom();
    const world = new THREE.Group();
    world.add(room.group);
    const sets = typewriters.map((t) => {
      const tw = buildTypewriter(t, t.id === typewriter.id);
      tw.update(null);
      world.add(tw.group, tw.chair);
      return tw;
    });
    world.updateMatrixWorld(true);
    const decor: { name: string; o: ReturnType<typeof obbOf> }[] = [];
    const walls: ReturnType<typeof obbOf>[] = [];
    room.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.name.startsWith("decor.")) decor.push({ name: m.name, o: obbOf(m) });
      if (m.name.startsWith("wall")) walls.push(obbOf(m));
    });
    expect(decor.length).toBeGreaterThan(8);
    const props = sets.flatMap((s) => [...solids(s.group), ...solids(s.chair)]).flatMap((s) => s.obbs());
    for (const d of decor) {
      for (const c of corners(d.o)) {
        expect(c.x).toBeGreaterThan(roomRect[0]);
        expect(c.x).toBeLessThan(roomRect[2]);
        expect(c.z).toBeGreaterThan(roomRect[1]);
        expect(c.z).toBeLessThan(roomRect[3]);
      }
      expect(walls.some((w) => intersects(d.o, w)), d.name).toBe(false);
      expect(props.some((p) => intersects(d.o, p)), d.name).toBe(false);
    }
  });
});
