import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { keepThroughLoss } from "../src/scene/stage";

describe("the scene survives its WebGL context being lost and restored", () => {
  it("asks the browser to restore the context, rebuilds the GPU-made environment, redraws the shadows and wakes the frame loop", () => {
    const canvas = new EventTarget();
    const first = new THREE.Texture();
    let disposed = 0;
    first.addEventListener("dispose", () => disposed++);
    const scene: { environment: THREE.Texture | null } = { environment: first };
    const made: THREE.Texture[] = [];
    const shadows = { needsUpdate: false };
    const restored = keepThroughLoss(canvas, scene, () => {
      const t = new THREE.Texture();
      made.push(t);
      return t;
    }, shadows);
    let woke = 0;
    const stop = restored(() => woke++);

    const lost = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(scene.environment).toBe(first);
    expect(woke).toBe(0);

    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(made).toHaveLength(1);
    expect(scene.environment).toBe(made[0]);
    expect(disposed).toBe(1);
    expect(shadows.needsUpdate).toBe(true);
    expect(woke).toBe(1);

    stop();
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(made).toHaveLength(2);
    expect(woke).toBe(1);
  });

  it("is wired into the stage and the main frame loop", () => {
    const stage = readFileSync(join(__dirname, "..", "src", "scene", "stage.ts"), "utf8");
    expect(stage).toMatch(/const restored = keepThroughLoss\(canvas, scene, environment, renderer\.shadowMap\);/);
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    // main.ts takes the restore once. Its handler re-primes the scene (prime.test.ts checks how) and wakes the
    // frame loop at once, so the loop runs through the compile, and again when the compile is done.
    expect(main.split("stage.restored(").length - 1).toBe(1);
    const from = main.indexOf("stage.restored(() => {");
    expect(from).toBeGreaterThan(-1);
    const handler = main.slice(from, main.indexOf("\n});\n", from) + "\n});".length);
    expect(handler).toMatch(/\n {2}loop\.wake\(\);\n\}\);$/);
    expect(handler).toMatch(/if \(n !== restores\) return;[^}]*loop\.wake\(\);\n\s+\}\);/);
  });
});
