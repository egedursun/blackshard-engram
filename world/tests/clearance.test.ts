import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { cycleSeconds } from "../src/anim/animations";
import { evaluate, timeline, type SequenceState } from "../src/anim/sequence";
import { TOOL } from "../src/anim/typing";
import { applyPose, poseFor } from "../src/character/pose";
import { buildRig } from "../src/character/rig";
import { BODIES, lookFor } from "../src/character/outfit";
import { buildTypewriter } from "../src/items/typewriter";
import { typewriter } from "../src/layout";
import { intersects, meshes, partsOf, solids } from "./obb";

const opts = { reducedMotion: false };
const tl = timeline(opts);
const end = tl.sitEnd + cycleSeconds(TOOL) * 3;

describe.each(BODIES)("%s body against the typewriter set", (kind) => {
  it("never touches the desk, typewriter, lamp or chair at 30 fps over the whole sequence", () => {
    const rig = buildRig(lookFor(kind));
    const tw = buildTypewriter(typewriter, true);
    const world = new THREE.Group();
    world.add(rig.root, tw.group, tw.chair);
    const body = meshes(rig.root);
    const props = [...solids(tw.group), ...solids(tw.chair)];
    const hits = new Map<string, number>();
    const set = (s: SequenceState) => {
      rig.root.position.set(s.x, 0, s.y);
      rig.root.rotation.y = s.heading;
      applyPose(rig, poseFor(s));
      tw.update(s);
      world.updateMatrixWorld(true);
    };
    for (let f = 0; f <= Math.ceil(end * 30); f++) {
      const t = f / 30;
      set(evaluate(t, opts));
      const propBoxes = props.map((p) => ({ name: p.name, boxes: p.obbs() }));
      for (const m of body) {
        const parts = partsOf(m);
        for (const p of propBoxes) {
          if (p.boxes.some((b) => parts.some((o) => intersects(o, b)))) {
            const key = `${m.parent?.name}/${p.name}`;
            if (!hits.has(key)) hits.set(key, t);
          }
        }
      }
    }
    expect([...hits.entries()].map(([k, t]) => `${k} first at ${t.toFixed(2)}s`)).toEqual([]);
  });

  it("keeps the chair clear of the desk and typewriter while it moves", () => {
    const tw = buildTypewriter(typewriter, true);
    const world = new THREE.Group();
    world.add(tw.group, tw.chair);
    const chairParts = solids(tw.chair);
    const desk = solids(tw.group);
    const hits = new Set<string>();
    for (let f = 0; f <= Math.ceil(end * 30); f++) {
      tw.update(evaluate(f / 30, opts));
      world.updateMatrixWorld(true);
      const d = desk.map((p) => ({ name: p.name, boxes: p.obbs() }));
      for (const c of chairParts)
        for (const b of c.obbs()) for (const p of d) if (p.boxes.some((x) => intersects(b, x))) hits.add(`${c.name}/${p.name}`);
    }
    expect([...hits]).toEqual([]);
  });
});
