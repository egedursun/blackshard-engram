import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { pianoTarget } from "../../src/anim/kits/music/piano";
import { harpTarget } from "../../src/anim/kits/music/harp";
import { bowAt } from "../../src/anim/kits/music/violin";
import { SCORES, beatSeconds, loopSeconds, noteTimes } from "../../src/anim/kits/music/score";
import { PLAY } from "../../src/anim/kits/music/common";
import { palmWorld } from "../../src/fx/held";
import { copiesOf } from "../../src/anim/spots";
import { holding, loopAt, part, snap, visible } from "./beat";

const NOTE_REACH = 0.05;

function palmAt(id: string, lt: number, side: "L" | "R"): THREE.Vector3 {
  return palmWorld(snap(id, move(id).enter + lt).af, side);
}

describe("music room beats: the hands land on the notes the score plays", () => {
  it("every loop is a whole number of bars at the score's tempo, and the beats mark the bars", () => {
    for (const id of ["piano", "harp", "guitar", "violin", "flute"] as const) {
      const m = move(id);
      const s = SCORES[id];
      expect(m.loop, id).toBeCloseTo(loopSeconds(s), 6);
      expect(m.loop / beatSeconds(s), id).toBeCloseTo(s.bars * s.meter, 6);
      expect((m.beats ?? []).map((b) => b.id), id).toEqual(Array.from({ length: s.bars }, (_, k) => `bar${k + 1}`));
    }
  });

  it("piano: each hand is over the key of every note it presses, at the moment the note sounds", () => {
    const s = copiesOf("piano")[0];
    const problems: string[] = [];
    for (const n of noteTimes(SCORES.piano)) {
      const lt = n.at + beatSeconds(SCORES.piano) * PLAY.attack * 1.5;
      const palm = palmAt("piano", lt, n.hand);
      const key = new THREE.Vector3(...pianoTarget(s, n.pitch));
      const d = Math.hypot(palm.x - key.x, palm.z - key.z);
      if (d > NOTE_REACH) problems.push(`${n.hand} ${n.pitch} at ${n.at.toFixed(2)}: ${d.toFixed(3)} m off the key`);
    }
    expect(problems).toEqual([]);
  });

  it("harp: each hand plucks the string of every note it plays", () => {
    const s = copiesOf("harp")[0];
    const problems: string[] = [];
    for (const n of noteTimes(SCORES.harp)) {
      const lt = n.at + 0.02;
      const palm = palmAt("harp", lt, n.hand);
      const at = new THREE.Vector3(...harpTarget(s, n.pitch, n.hand));
      const d = palm.distanceTo(at);
      if (d > NOTE_REACH * 1.5) problems.push(`${n.hand} ${n.pitch} at ${n.at.toFixed(2)}: ${d.toFixed(3)} m off the string`);
    }
    expect(problems).toEqual([]);
  });

  it("violin: the bow changes direction on every note and comes back to where the loop starts", () => {
    const s = SCORES.violin;
    const total = s.bars * s.meter;
    const start = bowAt(0).s;
    expect(bowAt(total - 1e-6).s).toBeCloseTo(start, 3);
    for (const n of s.notes) {
      const a = bowAt(n.at + 0.05).s;
      const b = bowAt(n.at + n.dur * 0.6).s;
      expect(Math.sign(b - a), `note at ${n.at}`).toBe(n.bow);
    }
  });

  it("guitar, violin and flute take the instrument off its stand or shelf, play it and put it back", () => {
    for (const [id, rest, kinds] of [
      ["guitar", "guitar.rest", ["guitar"]],
      ["violin", "violin.rest", ["violin", "bow"]],
      ["flute", "flute.rest", ["flute"]],
    ] as [string, string, string[]][]) {
      const m = move(id);
      const before = snap(id, 0.05);
      expect(visible(part(before, rest)), `${id} rests at the start`).toBe(true);
      const playing = snap(id, loopAt(id, 0.5));
      for (const k of kinds) expect(holding(playing, k), `${id} plays the ${k}`).toBe(true);
      expect(visible(part(playing, rest), 0.05), `${id} is off its rest while played`).toBe(false);
      const after = snap(id, m.enter + m.loop * 2 + m.exit + 0.3);
      expect(visible(part(after, rest)), `${id} is back at rest`).toBe(true);
    }
  });
});
