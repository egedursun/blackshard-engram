import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyPose, walkPose } from "../src/character/pose";
import { buildRobotRig } from "../src/character/robot";

function points(root: THREE.Object3D): Map<string, THREE.Vector3[]> {
  root.updateMatrixWorld(true);
  const out = new Map<string, THREE.Vector3[]>();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    if (m.isSkinnedMesh) m.skeleton.update();
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i);
      if (m.isSkinnedMesh) m.applyBoneTransform(i, v);
      const name = (m.material as THREE.Material).name;
      if (!out.has(name)) out.set(name, []);
      out.get(name)!.push(v.applyMatrix4(m.matrixWorld));
    }
  });
  return out;
}

describe("a robot drawn as a few skinned meshes", () => {
  it("draws one mesh per material instead of one per block", () => {
    const merged = buildRobotRig({ merged: true });
    const plain = buildRobotRig();
    let skins = 0;
    let blocks = 0;
    merged.root.traverse((o) => (skins += (o as THREE.Mesh).isMesh ? 1 : 0));
    plain.root.traverse((o) => (blocks += (o as THREE.Mesh).isMesh ? 1 : 0));
    expect(skins).toBe(6);
    expect(blocks).toBeGreaterThan(30);
  });

  it("puts every vertex where the separate blocks put it, in a walking pose away from the origin", () => {
    const merged = buildRobotRig({ merged: true });
    const plain = buildRobotRig();
    for (const r of [merged, plain]) {
      r.root.position.set(12.5, 0.1, 7.25);
      r.root.rotation.y = 1.1;
      applyPose(r, walkPose(0.8, 1));
    }
    const a = points(merged.root);
    const b = points(plain.root);
    expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
    for (const [name, list] of a) {
      const other = b.get(name)!;
      expect(list.length, name).toBe(other.length);
      const worst = Math.max(...list.map((v, i) => v.distanceTo(other[i])));
      expect(worst, name).toBeLessThan(1e-5);
    }
  });

  it("keeps fading, eyes and the veil on the robot's own materials", () => {
    const r = buildRobotRig({ merged: true });
    r.setOpacity(0.4);
    r.setEyes(1);
    const used = new Set<THREE.Material>();
    r.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh)
        used.add((o as THREE.Mesh).material as THREE.Material);
    });
    expect(
      [...used].every((m) =>
        r.materials.includes(m as THREE.MeshStandardMaterial),
      ),
    ).toBe(true);
    expect(r.materials.every((m) => m.opacity === 0.4)).toBe(true);
    expect(r.eyes.emissiveIntensity).toBeGreaterThan(0);
  });
});
