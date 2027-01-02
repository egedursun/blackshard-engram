import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { HELD_POOL_PER_FRAME, heldLayer, poolOf, type HeldLayer } from "../../src/fx/held";
import { move } from "../../src/anim/kits";
import { NEVER, NEVER_MOVE } from "../../src/anim/kits/bar/never";
import type { Staged } from "../../src/anim/kits/types";
import { spot } from "../../src/anim/spots";

// Never have I ever's props over a whole game: the owner's row grows by an empty glass every shot and by a row of full
// ones every sixth, and the engram pours, drinks and sets its glass down round after round. The held layer builds the
// move's props as the move starts (fx/held.ts heldPool), so from then on a long game builds no prop, material or
// geometry: every round after the first draws with what is already there.

function staged(engram: number[], owner: number[]): Staged {
  return { view: { game: "never_have_i_ever", color: "black", cells: [], mine: [], theirs: [], moved: null, ply: 0, never: { engram, owner } }, at: null, shift: 0 };
}

function count(layer: HeldLayer) {
  const geometries = new Set<string>();
  const materials = new Set<string>();
  const textures = new Set<string>();
  let objects = 0;
  layer.group.traverse((o) => {
    objects++;
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    geometries.add(m.geometry.uuid);
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
      materials.add(x.uuid);
      for (const v of Object.values(x)) if (v instanceof THREE.Texture) textures.add(v.uuid);
    }
  });
  return { geometries: geometries.size, materials: materials.size, textures: textures.size, objects };
}

describe("Never have I ever over a whole game", () => {
  it("keeps the held props' objects, geometries, materials and textures flat over 30 rounds, past the owner's last glass and through the exit", () => {
    const m = move(NEVER_MOVE);
    const s = spot("bar_counter_1");
    const ROUND = 8;
    const ROUNDS = 30;
    // Both drink in most rounds; the owner drinks more shots (20) than the row has glasses (18).
    const engram: number[] = [];
    const owner: number[] = [];
    for (let k = 0; k < ROUNDS; k++) {
      if (k % 3 !== 2) engram.push((NEVER.enter + 1.2 + k * ROUND) * 1000);
      if (k % 3 !== 1) owner.push((NEVER.enter + 3.2 + k * ROUND) * 1000);
    }
    const end = NEVER.enter + ROUNDS * ROUND;
    const a = new Actor({ start: m.startAt!(s) });
    a.push({ type: "animation_start", start: 0, animation: m.id, item: s.id, board: { ...staged(engram, owner), at: null } });
    a.push({ type: "animation_stop", at: end, animation: m.id });
    const layer = heldLayer();
    const pool = poolOf(NEVER_MOVE)!;
    const built = Object.values(pool).reduce((x, n) => x + n, 0);
    expect(built, "the pool names the row's glasses and the engram's things").toBeGreaterThan(NEVER.row * NEVER.rows);
    const seen: { round: number; counts: ReturnType<typeof count> }[] = [];
    let shownMost = 0;
    for (let t = 0; t < end + NEVER.exit + 0.5; t += 1 / 30) {
      const f = a.at(t);
      layer.update(f);
      shownMost = Math.max(shownMost, f.held.length);
      // Every prop a frame holds is one the pool built: nothing of the move is built after its start.
      if (t > Math.ceil(built / HELD_POOL_PER_FRAME) / 30 + 0.1) for (const h of f.held) expect(pool[h.kind], `${h.kind} at ${t.toFixed(2)} s is in the pool`).toBeGreaterThan(0);
      const k = Math.floor((t - NEVER.enter) / ROUND);
      if (k >= 0 && (seen.length === 0 || seen[seen.length - 1].round !== k)) seen.push({ round: k, counts: count(layer) });
    }
    seen.push({ round: ROUNDS, counts: count(layer) });
    expect(shownMost).toBeGreaterThan(NEVER.row * 2);
    // From the second round on (the first drink of each side has made its vessel's own drink to morph) nothing grows.
    const first = seen.find((x) => x.round === 2)!.counts;
    for (const x of seen.filter((x) => x.round >= 2)) expect(x.counts, `round ${x.round}`).toEqual(first);
  });
});
