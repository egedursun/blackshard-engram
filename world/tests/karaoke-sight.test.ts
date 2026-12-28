import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { headWorld } from "../src/anim/face";
import { SING } from "../src/anim/kits/karaoke/moves";
import { loadLateItems } from "../src/items/catalog";
import { ISO } from "../src/scene/camera";
import { blockerOf } from "./sightline";

beforeAll(async () => {
  await loadLateItems();
});

describe("the singer on the karaoke stage", () => {
  it("keeps the head and the mic in plain view of the camera, the default view and the follow view alike, all through the song", () => {
    const spot = copiesOf("karaoke_stage")[0];
    const ctx = { move: "karaoke", copy: 0, spot, stops: [], origin: { x: spot.stand.x, y: spot.stand.y, heading: spot.look }, robot: false };
    const hidden: string[] = [];
    expect(ISO.y).toBeGreaterThan(0);
    for (let t = 0; t < SING.loop; t += 0.5) {
      const f = move("karaoke").frame(ctx, "loop", t, { cycle: 0, cut: false, from: null, stopped: null });
      const head = new THREE.Vector3(0, 0.12, 0).applyMatrix4(headWorld(f));
      const mic = f.held.find((h) => h.kind === "karaoke_mic");
      expect(mic, `${t}: the mic is in hand`).toBeTruthy();
      for (const [what, p] of [
        ["head", head],
        ["mic", new THREE.Vector3(...mic!.at!)],
      ] as const) {
        const by = blockerOf(p);
        if (by) hidden.push(`${what} at ${t.toFixed(1)} s behind ${by}`);
      }
    }
    expect(hidden).toEqual([]);
  });
});
