import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { SkillHost } from "../../src/panel/games/skill3d/host";
import { BowlingScene, rackAt, type Rack, type Roll } from "../../src/panel/games/bowling/scene";
import { pinSpots } from "../../src/panel/games/bowling/props";
import { BOWL_PACE } from "../../src/panel/games/bowling/rules";

function host(): SkillHost {
  return {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(45, 1.4, 0.02, 60),
    tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#999", warning: "#fbbf24" },
    reduced: false,
    stats: { calls: 0, triangles: 0, frames: 0, budget: 48 },
    request() {},
    animate: () => () => {},
    resize() {},
    track: (r) => r,
    onReduced: () => () => {},
    dispose() {},
  };
}

const FULL = Array(10).fill(true) as boolean[];
const DT = 1 / 60;

function frameOf(standing: boolean[], down: number[], lying: boolean): number[] {
  const spots = pinSpots();
  return spots.flatMap(([x, y], i) => (!standing[i] ? [NaN, NaN, 0, 0] : lying && down.includes(i) ? [x + 0.05, y + 0.12, Math.PI / 2, 0.4] : [x, y, 0, 0]));
}

function rollFrom(by: "owner" | "engram", before: boolean[], down: number[]): Roll {
  const after = before.map((up, i) => up && !down.includes(i));
  const ball: number[] = [];
  for (let k = 0; k <= 60; k++) ball.push(0, 18.3 * (k / 60) + 1.5);
  return { ball, pins: [frameOf(before, [], false), frameOf(before, down, true)], pinsFrom: 1.0, fps: 60, events: [], stand: 25, left: false, by, before, after };
}

type Shot = { by: "owner" | "engram"; down: number[] };

function game(): { roll: Roll; next: Rack }[] {
  const frames: { owner: number[][]; engram: number[][] }[] = [
    { owner: [[0, 1, 2, 4, 7, 8, 3], [5, 9]], engram: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]] },
    { owner: [[0, 2, 4, 5, 8, 9], [1, 3]], engram: [[0, 1, 2, 4, 5, 7, 8, 9], [3]] },
    { owner: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]], engram: [[0, 1, 3, 4, 7], [2, 5, 8, 9, 6]] },
  ];
  const tenth: Shot[] = [
    { by: "owner", down: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
    { by: "owner", down: [0, 1, 2, 4, 5, 8, 9] },
    { by: "owner", down: [3, 7] },
    { by: "engram", down: [0, 1, 2, 4, 6] },
    { by: "engram", down: [3, 5, 7, 8, 9] },
    { by: "engram", down: [0, 2, 5] },
  ];
  const shots: { by: "owner" | "engram"; down: number[]; newRack: boolean }[] = [];
  for (const f of frames)
    for (const by of ["owner", "engram"] as const)
      f[by].forEach((down, i) => shots.push({ by, down, newRack: i === 0 }));
  tenth.forEach((s, i) => shots.push({ ...s, newRack: i === 0 || i === 3 }));
  const out: { roll: Roll; before: boolean[] }[] = [];
  let standing = FULL;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (s.newRack) standing = FULL;
    const roll = rollFrom(s.by, standing, s.down);
    out.push({ roll, before: standing });
    standing = roll.after.some(Boolean) ? roll.after : FULL;
  }
  return out.map((o, i) => ({ roll: o.roll, next: out[i + 1] ? { standing: out[i + 1].roll.before, at: rackAt(out[i + 1].roll.pins[0]) } : { standing: FULL, at: rackAt(undefined) } }));
}

const same = (a: boolean[], b: boolean[]) => a.every((v, i) => v === b[i]);
const show = (a: boolean[]) => a.map((v, i) => (v ? i + 1 : 0)).filter(Boolean).join(",") || "–";

describe("the bowling pin deck shows the server's standing pins at every moment of a whole game", () => {
  it("shows only the standing pins before each ball, sweeps readably and racks anew only at a new frame, for both players, frame by frame", () => {
    const scene = new BowlingScene(host(), "#22d3ee", "#f472b6");
    const racks: string[] = [];
    scene.onRack = (r) => racks.push(show(r));
    const plays = game();
    let current: Rack | null = null;
    scene.nextRack = () => current;
    scene.setRack(FULL, rackAt(undefined));
    for (const [n, { roll, next }] of plays.entries()) {
      const at = `ball ${n + 1} (${roll.by})`;
      if (n % 2 === 1) scene.setRack(FULL, rackAt(undefined));
      current = next;
      let finished = false;
      scene.play(roll, () => (finished = true));
      expect(show(scene.rack()), `${at}: right after the roll starts`).toBe(show(roll.before));
      const toggles = Array(10).fill(0);
      let prev = scene.rack();
      let sweepS = 0;
      let impact = false;
      for (let k = 0; k < 60 * 12 && !finished; k++) {
        scene.step(DT);
        const p = scene.phase;
        const rack = scene.rack();
        if (p.kind === "approach" || (p.kind === "roll" && p.t < roll.pinsFrom)) expect(show(rack), `${at}: before the ball reaches the pins`).toBe(show(roll.before));
        if (p.kind === "roll" && p.t >= roll.pinsFrom) impact = true;
        if (p.kind === "sweep") {
          sweepS += DT;
          rack.forEach((v, i) => {
            if (v !== prev[i]) toggles[i]++;
          });
          for (let i = 0; i < 10; i++) {
            if (!roll.before[i] && !next.standing[i]) expect(rack[i], `${at}: pin ${i + 1} was never on the deck`).toBe(false);
            const kept = roll.after[i] && next.standing[i] && same(roll.after.map((u, j) => u && next.standing[j]), next.standing);
            if (kept) expect(rack[i], `${at}: standing pin ${i + 1} is lifted and set back, never hidden`).toBe(true);
          }
        }
        prev = rack;
      }
      expect(finished, `${at}: the roll finishes`).toBe(true);
      expect(impact, `${at}: the ball reaches the pins`).toBe(true);
      expect(sweepS, `${at}: the pinsetter takes a readable 1.5–2 s`).toBeGreaterThanOrEqual(1.5);
      expect(sweepS).toBeLessThanOrEqual(2.05);
      for (let i = 0; i < 10; i++) expect(toggles[i], `${at}: pin ${i + 1} never flickers`).toBeLessThanOrEqual(2);
      expect(show(scene.rack()), `${at}: the deck ends on the next ball's rack`).toBe(show(next.standing));
    }
    expect(racks.length).toBeGreaterThan(plays.length * 2);
  });

  it("racks a full set only for a new frame, a strike or the tenth frame's bonus", () => {
    const plays = game();
    for (const [n, { roll, next }] of plays.entries()) {
      const fresh = same(next.standing, FULL);
      const frameDone = !roll.after.some(Boolean) || n + 1 === plays.length || same(plays[n + 1].roll.before, FULL);
      if (fresh) expect(frameDone, `ball ${n + 1}: a full rack follows only a finished frame or a strike`).toBe(true);
      else expect(same(next.standing, roll.after), `ball ${n + 1}: the next ball faces exactly the pins left standing`).toBe(true);
    }
    expect(BOWL_PACE.sweep).toBeGreaterThanOrEqual(1.5);
  });
});

describe("the pane hands the pinsetter the next ball's rack", () => {
  it("takes the queued roll's standing pins before the latest view, so a fast second ball never shows a stale rack", async () => {
    const { nextRackOf } = await import("../../src/panel/games/bowling/BowlingPane");
    const left = FULL.map((_, i) => i === 6 || i === 9);
    const queued = { before: left, pins: [frameOf(left, [], false)] } as unknown as import("../../src/protocol").RollView;
    const view = { standing: FULL, pins: [] } as unknown as import("../../src/protocol").BowlingView;
    expect(show(nextRackOf([{ roll: queued }], view).standing)).toBe("7,10");
    expect(show(nextRackOf([], view).standing)).toBe(show(FULL));
  });
});
