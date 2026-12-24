import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { warmCapsule } from "../src/fx/capsule";
import { warmMarks } from "../src/fx/marks";
import { buildWorld, ROBOT_POOL } from "../src/world";

function drawn(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let x: THREE.Object3D | null = m; x; x = x.parent)
      if (!x.visible) return;
    out.push(m);
  });
  return out;
}

const kinds = (meshes: THREE.Mesh[]) =>
  new Set(
    meshes
      .flatMap((m) => [].concat(m.material as never) as THREE.Material[])
      .map(
        (m) =>
          `${m.type}|${m.transparent}|${m.depthTest}|${m.side}|${(m as THREE.MeshStandardMaterial).alphaHash ?? false}`,
      ),
  );

describe("the boot splash compiles what first shows up later", () => {
  it("every mark kind is drawn once, with the queue plate's see-through paint among them", () => {
    const g = warmMarks();
    const meshes = drawn(g);
    expect(g.children.length).toBeGreaterThanOrEqual(7);
    expect(
      meshes.some(
        (m) =>
          m.name === "fx.mark.plate" &&
          (m.material as THREE.Material).transparent &&
          !(m.material as THREE.Material).depthTest,
      ),
    ).toBe(true);
  });

  it("a capsule is drawn with its shell, band and trail", () => {
    const meshes = drawn(warmCapsule("#22d3ee"));
    expect(meshes.length).toBeGreaterThan(3);
    expect(
      [...kinds(meshes)].some((k) => k.startsWith("MeshBasicMaterial|true")),
    ).toBe(true);
  });

  it("robots and the agent are drawn solid and fading under the floor, then put away", () => {
    const world = buildWorld(null);
    const before = world.group.children.length;
    const cool = world.warm({ x: 20, y: 12 });
    const shown = drawn(world.group);
    const k = [...kinds(shown)];
    expect(k.some((x) => x.endsWith("|true"))).toBe(true);
    expect(k.some((x) => x.endsWith("|false"))).toBe(true);
    expect(shown.some((m) => (m as THREE.SkinnedMesh).isSkinnedMesh)).toBe(
      true,
    );
    expect(
      world.group.children.filter((c) => c.position.y === ROBOT_POOL.under)
        .length,
    ).toBe(ROBOT_POOL.warm + 2);
    cool();
    expect(world.group.children.length).toBe(before);
  });
});
