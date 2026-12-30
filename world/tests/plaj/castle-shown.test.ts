import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { CASTLE } from "../../src/anim/kits/plaj/castle";
import { PLAJ_STATES, plajNow, setPlajCastle } from "../../src/anim/kits/plaj/states";
import { loadLateItems } from "../../src/items/catalog";
import { loadStation } from "../../src/station";
import { isHideable } from "../../src/station/ghostwalls";
import { PLAJ_CONTACT as C } from "../../src/station/plaj/contact";
import { runFor } from "../anim/harness";
import { useStation } from "../station-setup";

// The sandcastle as the loaded station draws it: the station's wall ghosting (ghostwalls.ts) must leave the beach's
// stock alone. Registered as a wall, the castle's instanced mesh, empty when the station loads, got a piece-id buffer
// for no instances, so every draw of the built castle failed while its shadow (which reads no piece id) still drew: the
// owner saw a build with shadow blocks and no castle. So the castle must be outside the ghosting, and rise above the
// sand while it is built and after.
useStation();

const ITEM = "plaj_sandcastle_1";

function castleOf(group: THREE.Object3D): THREE.InstancedMesh {
  const m = group.getObjectByName("plaj.castle") as THREE.InstancedMesh | undefined;
  if (!m) throw new Error("no castle mesh");
  return m;
}

// The tallest block's top over the sand and the lowest block's height, from the instances drawn.
function heights(m: THREE.InstancedMesh): { top: number; least: number } {
  const mi = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  let top = 0;
  let least = Infinity;
  for (let i = 0; i < m.count; i++) {
    m.getMatrixAt(i, mi);
    mi.decompose(p, q, s);
    top = Math.max(top, p.y + s.y / 2 - C.castle.patch);
    // The pit is one flat instance; every other instance is a block of sand.
    if (s.y > 0.01) least = Math.min(least, s.y);
  }
  return { top, least };
}

describe("the sandcastle the station draws", () => {
  it("is outside the station's wall ghosting, so its draws carry no piece ids", async () => {
    await loadLateItems();
    const layer = loadStation();
    const castle = castleOf(layer.group);
    expect(castle.geometry.getAttribute("pieceId"), "no piece-id buffer on the castle").toBeUndefined();
    expect(isHideable(castle.material as THREE.Material), "its material is not patched to hide wall pieces").toBe(false);
  });

  it("rises in blocks above the sand while it is built and stands after the build", async () => {
    await loadLateItems();
    const layer = loadStation();
    const plaj = layer.venues.find((v) => v.group.getObjectByName("plaj.castle"))!;
    const castle = castleOf(plaj.group);
    const m = move("plaj_sandcastle");
    const run = runFor(m, ITEM, { loops: 8 });
    let last = 0;
    for (const k of [1, 3, 6]) {
      const t = m.enter + CASTLE.loop * k + CASTLE.loop * 0.95;
      const st = run.actor.at(t).items.find((i) => i.id === ITEM)!;
      PLAJ_STATES.set(ITEM, st);
      plaj.update!(t, 1 / 30, []);
      const h = heights(castle);
      expect(castle.visible, `built ${k} loops: shown`).toBe(true);
      expect(castle.count, `built ${k} loops: blocks`).toBeGreaterThan(last);
      expect(h.least, `built ${k} loops: every block has height`).toBeGreaterThan(0.02);
      expect(h.top, `built ${k} loops: above the sand`).toBeGreaterThan(0.08);
      last = castle.count;
    }
    PLAJ_STATES.delete(ITEM);
    const now = plajNow();
    setPlajCastle({ item: ITEM, built_at: now - 1000, until: now + 7_200_000, ran_ms: 120_000, loop_ms: CASTLE.loop * 8 * 1000 }, 0);
    plaj.moving!(() => true);
    plaj.update!(200, 1 / 30, []);
    expect(castle.visible, "after the build: standing").toBe(true);
    expect(castle.count).toBeGreaterThanOrEqual(last);
    expect(heights(castle).top).toBeGreaterThan(0.08);
    setPlajCastle(null, 0);
  });
});
