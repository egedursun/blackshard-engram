import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { evaluate } from "../src/anim/sequence";
import { LAMP, buildTypewriter, lampPool } from "../src/items/typewriter";
import { typewriter } from "../src/layout";

function lights(root: THREE.Object3D): THREE.Light[] {
  const out: THREE.Light[] = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push(o as THREE.Light);
  });
  return out;
}

describe("the typewriter lamps keep the scene's light count fixed", () => {
  it("a lit typewriter adds no light of its own, only an anchor the pool follows", () => {
    const tw = buildTypewriter(typewriter, true);
    expect(lights(tw.group)).toEqual([]);
    expect(tw.group.getObjectByName(LAMP.anchor)).toBeDefined();
  });

  it("an idle typewriter asks for no light and a lit one asks for its lamp", () => {
    const tw = buildTypewriter(typewriter, true);
    const anchor = tw.group.getObjectByName(LAMP.anchor)!;
    tw.update(null);
    expect(anchor.userData.power).toBe(0);
    const lit = [10, 20, 30, 40, 60].map((t) => evaluate(t, { reducedMotion: false })).find((s) => s.lit > 0.9)!;
    tw.update(lit);
    expect(anchor.userData.power).toBeGreaterThanOrEqual(lit.lit * LAMP.power * 0.88);
  });

  it("the pool always holds the same lights, lights the brightest typewriters and parks the rest", () => {
    const pool = lampPool();
    expect(pool.lights).toHaveLength(LAMP.pool);
    expect(pool.lights.every((l) => !l.castShadow)).toBe(true);
    const scene = new THREE.Scene();
    scene.add(pool.group);
    const tws = [0, 1, 2].map(() => buildTypewriter(typewriter, true));
    tws.forEach((t, i) => {
      t.group.position.set(i * 3, 0, 0);
      scene.add(t.group);
    });
    scene.updateMatrixWorld(true);
    const anchors = tws.map((t) => t.group.getObjectByName(LAMP.anchor)!);
    for (const t of tws) t.update(null);
    anchors[0].userData.power = 0.5;
    anchors[1].userData.power = 2;
    pool.follow(anchors);
    expect(lights(scene)).toHaveLength(LAMP.pool);
    expect(pool.lights.map((l) => l.intensity)).toEqual([2, 0.5]);
    expect(pool.lights[0].position.x).toBeCloseTo(anchors[1].getWorldPosition(new THREE.Vector3()).x, 6);
    expect(pool.lights[1].position.x).toBeCloseTo(anchors[0].getWorldPosition(new THREE.Vector3()).x, 6);
    for (const t of tws) t.update(null);
    pool.follow(anchors);
    expect(pool.lights.map((l) => [l.intensity, l.position.y])).toEqual(Array.from({ length: LAMP.pool }, () => [0, LAMP.park]));
    expect(lights(scene)).toHaveLength(LAMP.pool);
  });
});
