import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { installKamp } from "./fixture";

installKamp();

const { move } = await import("../../src/anim/kits");
const { heldMatrix } = await import("../../src/fx/held");
const { buildProp } = await import("../../src/fx/props");
const { FLOAT, ROD, TROUT } = await import("../../src/station/kamp/stock");
const { KAMP_DIMS: D } = await import("../../src/station/kamp/dims");
const { FISH, FISHING } = await import("../../src/anim/kits/kamp/fish");
const { GRILL_MEALS } = await import("../../src/anim/kits/kamp/grill");
const { kampCues, KAMP_CUE_SOUNDS } = await import("../../src/sfx/kamp");
const { runFor } = await import("../anim/harness");

type AF = ReturnType<ReturnType<typeof runFor>["actor"]["at"]>;
type H = AF["held"][number];

const FPS = 30;

function point(af: AF, h: H, local: [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(...local).applyMatrix4(heldMatrix(af, h));
}

const boxes = new Map<string, THREE.Box3>();

// A held piece's lowest point in the world.
function bottom(af: AF, h: H): number {
  const g = buildProp(h.kind);
  if (!g) throw new Error(`no prop ${h.kind}`);
  g.updateMatrixWorld(true);
  const box = boxes.get(h.kind) ?? new THREE.Box3().setFromObject(g);
  boxes.set(h.kind, box);
  const m = heldMatrix(af, h);
  let low = Infinity;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) low = Math.min(low, new THREE.Vector3(x, y, z).applyMatrix4(m).y);
  return low;
}

// The fishing: the line runs from the rod's tip to the float's eye, the hook line from the float's base to the hook,
// and while the trout is on the hook its mouth is the hook's end, in every frame of the fishing.
describe("the fishing tackle hangs together", () => {
  it("joins the rod's tip, the float, the hook and the trout's mouth in every frame", () => {
    const m = move("kamp_fish");
    const run = runFor(m, "kamp_fishing_1", {});
    const marks = FISH.marks;
    const problems: string[] = [];
    let seen = 0;
    for (let i = 0; i <= marks[marks.length - 1] * FPS; i++) {
      const t = i / FPS;
      const af = run.actor.at(t);
      const rod = af.held.find((h) => h.kind === "kamp.rod");
      const float = af.held.find((h) => h.kind === "kamp.float");
      const lines = af.held.filter((h) => h.kind === "kamp.line");
      if (!rod || !float || rod.opacity < 0.01) continue;
      seen++;
      const tip = point(af, rod, ROD.tip);
      const eye = point(af, float, [0, 0, 0]);
      const base = eye.clone().add(new THREE.Vector3(0, -FLOAT.h, 0));
      const ends = lines.map((l) => [point(af, l, [0, 0, 0]), point(af, l, [0, 1, 0])] as const);
      const joins = (a: THREE.Vector3, b: THREE.Vector3) => ends.find(([p, q]) => (p.distanceTo(a) < 0.002 && q.distanceTo(b) < 0.002) || (p.distanceTo(b) < 0.002 && q.distanceTo(a) < 0.002));
      if (!joins(tip, eye)) problems.push(`t=${t.toFixed(2)}: no line from the rod's tip to the float`);
      const hook = ends.find(([p, q]) => q.distanceTo(base) < 0.002 || p.distanceTo(base) < 0.002);
      if (!hook) problems.push(`t=${t.toFixed(2)}: no hook line under the float`);
      const fish = af.held.find((h) => h.kind.startsWith("kamp.piece.trout."));
      // From the strike (the trout coming in under the float as it is struck) until the hand takes it.
      const hooked = t >= marks[FISHING.strike] + 0.1 && t < marks[FISHING.grab];
      if (hooked) {
        if (!fish) problems.push(`t=${t.toFixed(2)}: the trout is not on the hook`);
        else if (hook) {
          const end = hook[0].distanceTo(base) < 0.002 ? hook[1] : hook[0];
          const mouth = point(af, fish, TROUT.mouth);
          if (mouth.distanceTo(end) > 0.002) problems.push(`t=${t.toFixed(2)}: the trout's mouth is ${mouth.distanceTo(end).toFixed(3)} m off the hook`);
        }
      }
      if (problems.length > 8) break;
    }
    expect(problems).toEqual([]);
    expect(seen).toBeGreaterThan(FPS * 15);
  });
});

// The grill meals and the trout: every piece lying still (or riding on the plate it lies on) rests on the grate or on
// the plate's floor, never floating over it or sunk into it (the trout from the moment a plate is out at the grill).
describe("the food rests on the grate and on the plate", () => {
  for (const id of [...GRILL_MEALS.map((g) => `kamp_grill.${g}`), "kamp_fish"])
    it(`${id}: nothing floats or sinks`, () => {
      const m = move(id);
      const run = runFor(m, id === "kamp_fish" ? "kamp_fishing_1" : "kamp_chair_1", {});
      const problems: string[] = [];
      let prev: Map<string, THREE.Vector3> | null = null;
      let prevPlate: THREE.Vector3 | null = null;
      let checked = 0;
      for (let i = 0; i <= m.enter * FPS; i++) {
        const t = i / FPS;
        const af = run.actor.at(t);
        const plate = af.held.find((h) => h.kind === "kamp.plate");
        const plateAt = plate?.at ? new THREE.Vector3(...plate.at) : null;
        // The trout is on a surface from the grill on (until then it is in the pond, on the hook or in the hand).
        if (!plate && id === "kamp_fish") continue;
        const now = new Map<string, THREE.Vector3>();
        for (const h of af.held) {
          if (!h.kind.startsWith("kamp.piece.") || h.hand || !h.at || h.opacity < 0.5) continue;
          const at = new THREE.Vector3(...h.at);
          now.set(h.kind, at);
          const was = prev?.get(h.kind);
          if (!was) continue;
          const still = at.distanceTo(was) < 1e-4;
          const riding = !!(plateAt && prevPlate && at.clone().sub(was).distanceTo(plateAt.clone().sub(prevPlate)) < 1e-4 && plateAt.distanceTo(prevPlate) > 1e-4);
          if (!still && !riding) continue;
          const low = bottom(af, h);
          const surfaces = [D.grill.grate - 0.0005, ...(plateAt ? [plateAt.y + 0.003] : [])];
          const gap = Math.min(...surfaces.map((y) => Math.abs(low - y)));
          checked++;
          if (gap > 0.002) problems.push(`t=${t.toFixed(2)} ${h.kind}: ${gap.toFixed(4)} m off its surface (low ${low.toFixed(4)})`);
        }
        prev = now;
        prevPlate = plateAt;
        if (problems.length > 8) break;
      }
      expect(problems).toEqual([]);
      expect(checked).toBeGreaterThan(100);
    });
});

// Every meal's sounds are house sounds the camp preloads, on moments inside the move.
describe("the camp meals' sounds", () => {
  for (const id of [...GRILL_MEALS.map((g) => `kamp_grill.${g}`), "kamp_fish"])
    it(`${id} has its sounds on its own moments`, () => {
      const m = move(id);
      const cues = kampCues(id, null);
      expect(cues?.length).toBeGreaterThan(10);
      for (const c of cues!) {
        for (const s of "sounds" in c ? c.sounds : [c.sound]) expect(KAMP_CUE_SOUNDS).toContain(s);
        if (c.kind === "once") expect(c.at).toBeLessThanOrEqual(c.when === "enter" ? m.enter : c.when === "exit" ? m.exit : m.loop);
      }
    });
});
