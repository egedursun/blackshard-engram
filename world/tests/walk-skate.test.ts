import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { solve } from "../src/anim/frame";
import { WALK, pathOf, walkAlong } from "../src/anim/kits/kit";

const FPS = 60;
const SKATE = 0.006;
const CONTACT = 0.004;
const POINTS = [-0.06, 0.045, 0.15];

function contacts(t: number, path: ReturnType<typeof pathOf>): THREE.Vector3[] {
  const f = solve(walkAlong(path, Math.min(t * WALK, path.length), t));
  const root = new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
  return (["L", "R"] as const).flatMap((s) => POINTS.map((z) => new THREE.Vector3(0, -0.061, z).applyMatrix4(f.skeleton[`foot.${s}`]).applyMatrix4(root)));
}

describe("walk contact", () => {
  it("keeps planted heels and toes still on the floor while walking at full speed", () => {
    const path = pathOf([{ x: 0, y: 0 }, { x: 0, y: 12 }]);
    let worst = 0;
    for (let k = 90; k < 320; k++) {
      const a = contacts(k / FPS, path);
      const b = contacts((k + 1) / FPS, path);
      a.forEach((p, i) => {
        if (p.y > CONTACT || b[i].y > CONTACT) return;
        const d = Math.hypot(b[i].x - p.x, b[i].z - p.z);
        worst = Math.max(worst, d);
      });
    }
    expect(worst).toBeLessThan(SKATE);
  });
});
