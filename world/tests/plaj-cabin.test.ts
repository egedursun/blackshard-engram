import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor } from "../src/anim/actor";
import { move } from "../src/anim/kits";
import { spot } from "../src/anim/spots";
import { house } from "../src/house";
import { compactLive } from "../src/fx/compact";
import { buildLive, emptyFx } from "../src/fx/live";
import { CABIN, CHANGING } from "../src/items/spa/dims";
import { station } from "../src/station/layout";
import { useStation } from "./station-setup";

// The beach's changing cabins are the spa's changing_cabin placed a second and third time (the owner's rule: the
// cabin is the wardrobe, only in another place). Each copy stands, opens and closes exactly as the spa's does.
useStation();

const SPA = "changing_cabin_1";
const BEACH = station.items.filter((i) => i.item === CHANGING.item).map((i) => i.id);

// The cabin door's swing through a whole change at a copy: the engram walks in from its stand, dresses, walks out and
// on.
function swing(id: string): { t: number; door: number }[] {
  const m = move("wardrobe.cabin");
  const s = spot(id);
  const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
  actor.push({ type: "animation_start", start: 1, animation: m.id, item: id });
  // It stops after one dressing cycle, walks back out of the cabin in the move's exit, then walks 2.5 m away from the
  // door along its look's opposite.
  const stop = 1 + m.enter + m.loop;
  const away = stop + m.exit + 0.2;
  actor.push({ type: "animation_stop", at: stop, animation: m.id });
  const back = { x: s.stand.x - Math.sin(s.look) * 2.5, y: s.stand.y - Math.cos(s.look) * 2.5 };
  actor.push({ type: "actor_move", start: away, duration: 3, path: [{ x: s.stand.x, y: s.stand.y }, back] });
  const live = buildLive(s.place);
  const door = live.part("changing.door");
  expect(door, `${id} has the cabin's door`).not.toBeNull();
  const out: { t: number; door: number }[] = [];
  const end = away + 3 + 2;
  for (let t = 0; t <= end + 1e-9; t += 0.1) {
    const af = actor.at(t);
    live.update(af.items.find((x) => x.id === id) ?? emptyFx(t));
    out.push({ t, door: door!.rotation.y });
  }
  return out;
}

// The door's opaque meshes, each as a box in the door leaf's own frame (x from the hinge, y up), on a live model compacted
// as the world compacts it, plus where the leaf's free edge stands in the world at a door angle. Glass is left out: a
// clear pane that turns shows nothing on screen, so only opaque meshes count as a visible door.
function opaqueDoor(id: string, angle: number): { boxes: THREE.Box3[]; edge: THREE.Vector3 } {
  const live = buildLive(spot(id).place);
  compactLive(live);
  const door = live.part("changing.door")!;
  door.rotation.y = angle;
  live.root.updateMatrixWorld(true);
  const toDoor = door.matrixWorld.clone().invert();
  const boxes: THREE.Box3[] = [];
  door.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m.material as THREE.Material).transparent) return;
    m.geometry.computeBoundingBox();
    boxes.push(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toDoor, m.matrixWorld)));
  });
  return { boxes, edge: door.localToWorld(new THREE.Vector3(CABIN.door.w, 0, 0)) };
}

describe("the beach's changing cabins are the spa's", () => {
  it("are two more copies of the spa's cabin, sized, used and placed relative to their box as the spa's is", () => {
    expect(BEACH.sort()).toEqual(["plaj_cabin_1", "plaj_cabin_2"]);
    const rel = (id: string) => {
      const i = [...station.items, ...house.items].find((q) => q.id === id)!;
      const b = i.box;
      const r = (p: [number, number]) => [+(p[0] - b[0]).toFixed(3), +(p[1] - b[1]).toFixed(3)];
      return { w: +(b[2] - b[0]).toFixed(3), d: +(b[3] - b[1]).toFixed(3), stand: r(i.stand), look: r(i.look), pose: r(i.pose), poseLook: r(i.pose_look) };
    };
    for (const id of ["plaj_cabin_1", "plaj_cabin_2"]) expect(rel(id), id).toEqual(rel(SPA));
  });

  it("open the door for the engram going in and coming out and close it after, exactly as the spa's cabin does", () => {
    const spa = swing(SPA);
    const shut = Math.abs(spa[0].door);
    expect(shut).toBeLessThan(1e-6);
    expect(Math.max(...spa.map((s) => Math.abs(s.door))), "the spa door opens").toBeGreaterThan(1);
    expect(Math.abs(spa[spa.length - 1].door), "the spa door closes after").toBeLessThan(1e-6);
    for (const id of ["plaj_cabin_1", "plaj_cabin_2"]) {
      const beach = swing(id);
      expect(beach.length).toBe(spa.length);
      for (let k = 0; k < spa.length; k++) expect(Math.abs(beach[k].door - spa[k].door), `${id} at ${spa[k].t.toFixed(1)} s`).toBeLessThan(1e-6);
    }
  });

  // The owner saw the beach door neither open nor shut: it turned, but it was clear glass whose opaque parts, the hinge
  // bar (it stays in the jamb) and the handle, do not outline it. The leaf's opaque body has to run up its free edge
  // and along its top and foot, and the free edge has to sweep across the doorway as the door swings.
  it("have a door whose opaque frame outlines the leaf's free edge, top and foot, and sweeps across the doorway", () => {
    const W = CABIN.door.w;
    const H = CABIN.door.h;
    for (const id of [SPA, "plaj_cabin_1", "plaj_cabin_2"]) {
      const { boxes } = opaqueDoor(id, 0);
      const tall = (b: THREE.Box3) => b.max.y - b.min.y > 0.9 * H;
      const wide = (b: THREE.Box3) => b.max.x - b.min.x > 0.8 * W;
      expect(boxes.some((b) => b.min.x > W - 0.1 && tall(b)), `${id}: an opaque stile up the free edge`).toBe(true);
      expect(boxes.some((b) => b.min.y > H - 0.1 && wide(b)), `${id}: an opaque rail along the top`).toBe(true);
      expect(boxes.some((b) => b.max.y < 0.2 && wide(b)), `${id}: an opaque rail along the foot`).toBe(true);
      const moved = opaqueDoor(id, 0).edge.distanceTo(opaqueDoor(id, Math.PI / 2).edge);
      expect(moved, `${id}: the free edge sweeps across the doorway as the door opens`).toBeGreaterThan(0.8 * W);
    }
  });
});
