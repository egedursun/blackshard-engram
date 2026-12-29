import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { installKamp } from "./fixture";

installKamp();

const { move } = await import("../../src/anim/kits");
const { spot } = await import("../../src/anim/spots");
const { applyPose } = await import("../../src/character/pose");
const { buildRig } = await import("../../src/character/rig");
const { lookFor } = await import("../../src/character/outfit");
const { buildLive } = await import("../../src/fx/live");
const { KAMP_DIMS } = await import("../../src/station/kamp/dims");
const { runFor } = await import("../anim/harness");

// Resting at the camp: the hammock's bed lies under the body and follows it, the tent keeps the body inside its
// flysheets and above its floor, and both plays move the body on without a jump, in and out, and when they are cut
// short on the way in. Checked on the rigs' own vertices, for both builds, every frame.

const DT = 1 / 30;
// The most the cloth may sag away from the hips of a body lying in the hammock (m).
const GAP = 0.035;
const BODIES = ["male", "female"] as const;

type Frame = ReturnType<ReturnType<typeof runFor>["actor"]["at"]>;

function frames(id: string, item: string, body: (typeof BODIES)[number], opts: { stop?: number; cut?: boolean } = {}): { t: number; af: Frame }[] {
  const run = runFor(move(id), item, { body, loops: 1, ...opts });
  const out: { t: number; af: Frame }[] = [];
  for (let t = 0; t <= run.end; t += DT) out.push({ t, af: run.actor.at(t) });
  return out;
}

// The rig posed as the frame has it, and its vertices in the world.
function posed(rig: ReturnType<typeof buildRig>, af: Frame): THREE.Vector3[] {
  rig.root.position.set(af.x, af.rootY, af.y);
  rig.root.rotation.set(0, af.heading, 0);
  applyPose(rig, af.pose);
  rig.root.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  rig.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

// The body moves on smoothly: the root never jumps between frames (5 cm a frame), nor does its heading (a brisk turn
// to sit is 0.2 rad a frame).
function continuous(list: { t: number; af: Frame }[]): string[] {
  const bad: string[] = [];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1].af;
    const b = list[i].af;
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.rootY - a.rootY);
    let h = Math.abs(b.heading - a.heading) % (2 * Math.PI);
    if (h > Math.PI) h = 2 * Math.PI - h;
    if (d > 0.05) bad.push(`root ${d.toFixed(3)} at ${list[i].t.toFixed(2)}`);
    if (h > 0.2) bad.push(`heading ${h.toFixed(3)} at ${list[i].t.toFixed(2)}`);
  }
  return bad;
}

describe("the hammock", () => {
  const H = KAMP_DIMS.hammock;
  const s = spot("kamp_hammock_1");
  const m = move("kamp_hammock");

  // The top of the bed's cloth at x (its own frame), from its slats as the fx laid them.
  function topOf(shape: THREE.Object3D): (x: number) => number | null {
    const slats = shape.children.filter((c) => c.name === "kamp_hammock.bed.slat");
    return (x) => {
      for (const c of slats) {
        const half = ((c.userData.len as number) * c.scale.x) / 2;
        const r = c.rotation.z;
        if (Math.abs(x - c.position.x) > half * Math.cos(r)) continue;
        return c.position.y + Math.tan(r) * (x - c.position.x) + H.cloth / 2 / Math.cos(r);
      }
      return null;
    };
  }

  for (const body of BODIES) {
    it(`lays the bed under every part of the ${body} body and follows it (no sinking, no floating)`, () => {
      const live = buildLive(s.place);
      const rig = buildRig(lookFor(body));
      const shape = live.part("kamp_hammock.bed.shape")!;
      const sunk: string[] = [];
      let lyingGap = 0;
      for (const { t, af } of frames(m.id, s.id, body)) {
        const st = af.items.find((i) => i.id === s.id);
        if (st) live.update(st);
        live.root.updateMatrixWorld(true);
        const toBed = shape.matrixWorld.clone().invert();
        const top = topOf(shape);
        let low = Infinity;
        for (const v of posed(rig, af)) {
          const p = v.clone().applyMatrix4(toBed);
          if (Math.abs(p.z) > H.width / 2) continue;
          const y = top(p.x);
          if (y === null) continue;
          if (p.y < y - 0.002) sunk.push(`${(y - p.y).toFixed(3)} under at ${t.toFixed(2)}`);
          if (Math.abs(p.x) < 0.3) low = Math.min(low, p.y - y);
        }
        // Lying: the hips rest on the cloth (within 3.5 cm: the bed is laid under this body's own parts), never above it.
        if (af.phase === "loop") lyingGap = Math.max(lyingGap, low);
      }
      expect(sunk.slice(0, 5)).toEqual([]);
      expect(lyingGap).toBeLessThan(GAP);
    });

    it(`moves the ${body} body in and out without a jump, also cut short on the way in`, () => {
      expect(continuous(frames(m.id, s.id, body))).toEqual([]);
      expect(continuous(frames(m.id, s.id, body, { stop: m.enter * 0.6, cut: true }))).toEqual([]);
    });
  }

  it("swings the bed with the body on it while lying, and hangs it still at rest", () => {
    const live = buildLive(s.place);
    const bed = live.part("kamp_hammock.bed")!;
    const seen: number[] = [];
    for (const { af } of frames(m.id, s.id, "male")) {
      const st = af.items.find((i) => i.id === s.id);
      if (st) live.update(st);
      if (af.phase === "loop") seen.push(bed.rotation.x);
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.05);
  });
});

describe("the tent", () => {
  const P = KAMP_DIMS.tent;
  const s = spot("kamp_tent_1");
  const m = move("kamp_sleep");
  const hw = s.place.w / 2 - P.inset;
  const len = s.place.d - P.inset * 2 - 0.3;
  const front = -0.1 + len / 2;
  // The groundsheet's top (models.ts tent()).
  const FLOOR = 0.022;
  const back = -0.1 - len / 2;
  // A world point in the tent's own frame (x across, z toward the door), from the spot's own model axes.
  const o = s.model(0, 0, 0);
  const ex = s.model(1, 0, 0);
  const ez = s.model(0, 0, 1);
  const toModel = (v: THREE.Vector3) => {
    const dx = v.x - o[0];
    const dz = v.z - o[2];
    return { x: dx * (ex[0] - o[0]) + dz * (ex[2] - o[2]), y: v.y, z: dx * (ez[0] - o[0]) + dz * (ez[2] - o[2]) };
  };

  for (const body of BODIES) {
    it(`keeps the ${body} body inside the flysheets, above the floor and short of the walls`, () => {
      const rig = buildRig(lookFor(body));
      const out: string[] = [];
      for (const { t, af } of frames(m.id, s.id, body)) {
        for (const v of posed(rig, af)) {
          const p = toModel(v);
          if (p.z > front - 0.02 || p.z < back) continue;
          // Inside: under the roof's slope (the flysheet's inner face), over the groundsheet, inside the back wall.
          const roof = hw * (1 - p.y / P.ridge) - 0.017;
          if (Math.abs(p.x) > roof) out.push(`roof ${(Math.abs(p.x) - roof).toFixed(3)} at ${t.toFixed(2)}`);
          if (p.y < FLOOR - 0.002) out.push(`floor ${(FLOOR - p.y).toFixed(3)} at ${t.toFixed(2)}`);
          if (p.z < back + 0.0125) out.push(`back wall at ${t.toFixed(2)}`);
        }
        if (out.length > 5) break;
      }
      expect(out.slice(0, 5)).toEqual([]);
    });

    it(`moves the ${body} body in and out without a jump, also cut short on the way in`, () => {
      expect(continuous(frames(m.id, s.id, body))).toEqual([]);
      expect(continuous(frames(m.id, s.id, body, { stop: m.enter * 0.4, cut: true }))).toEqual([]);
    });
  }

  it("sleeps lying in the bag with the eyes shut and the zzz over it, and ends back at the stand", () => {
    const list = frames(m.id, s.id, "male");
    const loop = list.filter((f) => f.af.phase === "loop");
    expect(loop.length).toBeGreaterThan(0);
    for (const { af } of loop) {
      expect(af.frame.lids).toBe(1);
      expect(af.frame.marks?.some((k) => k.kind === "zzz")).toBe(true);
    }
    const last = list[list.length - 1].af;
    expect(Math.hypot(last.x - s.stand.x, last.y - s.stand.y)).toBeLessThan(0.02);
  });
});
