import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { FxState } from "../../src/anim/kits/types";
import { BEACH_ORDERS, plajMove, timesOf } from "../../src/anim/kits/plaj/buffet-plan";
import { stationOf } from "../../src/anim/kits/kafe/times";
import { buildProp } from "../../src/fx/props";
import { PLAJ_CLOCK, PLAJ_STATES } from "../../src/anim/kits/plaj/states";
import { station } from "../../src/station/layout";
import { buildPlajBuffet, kioskOf } from "../../src/station/plaj/buffet";
import { kioskStrips } from "../../src/anim/kits/plaj/buffet-robot";
import { DECOR_MODELS } from "../../src/items/catalog";
import { toWorld } from "../../src/items/place";
import { stationPlacements } from "../../src/station";
import { useStation } from "../station-setup";

// The kiosk robot's layer (station/plaj/buffet.ts) driven by a lounger order's live state the way the lounger's kit
// writes it: it never moves its root faster than a walk while it is seen, and after the window has been away it
// draws the frame of the moment it is back (no racing through the missed time).

useStation();

const v = station.venues.find((x) => x.id === "plaj")!;
const RATE = 60;
const WALK = 2.0;

function state(move: string, phase: FxState["phase"], t: number, origin: number, time: number): FxState {
  return { move, phase, t, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time, robot: false, started: origin, origin, walk: 2000 };
}

function drive(at: (time: number) => FxState | null, from: number, to: number, layer: ReturnType<typeof buildPlajBuffet>, roots: { t: number; x: number; y: number }[]): void {
  for (let n = Math.round(from * RATE); n <= Math.round(to * RATE); n++) {
    const time = n / RATE;
    const st = at(time);
    PLAJ_STATES.clear();
    if (st) {
      PLAJ_STATES.set("plaj_lounger_1", st);
      PLAJ_CLOCK.time = time;
      PLAJ_CLOCK.frame = PLAJ_CLOCK.now;
    }
    layer.update(time, 1 / RATE, []);
    PLAJ_CLOCK.now++;
    const r = layer.roots()[0];
    roots.push({ t: time, x: r.x, y: r.y });
  }
}

describe("the beach buffet's robot layer", () => {
  it("makes a whole order, takes the empties away and goes home without ever moving faster than a walk", () => {
    const o = BEACH_ORDERS.find((x) => x.kind === "meal")!;
    const T = timesOf(o);
    const layer = buildPlajBuffet(v);
    const roots: { t: number; x: number; y: number }[] = [];
    const exitAt = T.enter + 10;
    drive((time) => (time < T.enter ? state(plajMove(o), "enter", time, 0, time) : time < exitAt ? state(plajMove(o), "loop", time - T.enter, 0, time) : time < exitAt + T.exit ? state(plajMove(o), "exit", time - exitAt, 0, time) : null), 0, exitAt + T.exit + 20, layer, roots);
    const fast: string[] = [];
    for (let i = 1; i < roots.length; i++) {
      const d = Math.hypot(roots[i].x - roots[i - 1].x, roots[i].y - roots[i - 1].y);
      if (d > WALK / RATE + 1e-6) fast.push(`${d.toFixed(3)} m at ${roots[i].t.toFixed(2)}`);
    }
    expect(fast.slice(0, 6)).toEqual([]);
    expect(layer.moving(() => true)).toBe(false);
  });

  it("after the window was away, draws the frame of the moment it is back and carries on at the real pace", () => {
    const o = BEACH_ORDERS.find((x) => x.kind === "drink")!;
    const layer = buildPlajBuffet(v);
    const roots: { t: number; x: number; y: number }[] = [];
    const at = (time: number) => state(plajMove(o), "enter", time, 0, time);
    drive(at, 0, 4, layer, roots);
    const away = roots.length;
    drive(at, 12, 20, layer, roots);
    const back = roots.slice(away);
    const fast: string[] = [];
    for (let i = 1; i < back.length; i++) {
      const d = Math.hypot(back[i].x - back[i - 1].x, back[i].y - back[i - 1].y);
      if (d > WALK / RATE + 1e-6) fast.push(`${d.toFixed(3)} m at ${back[i].t.toFixed(2)}`);
    }
    expect(fast.slice(0, 6)).toEqual([]);
    // The same frame as a layer that never stopped watching.
    const watched = buildPlajBuffet(v);
    const all: { t: number; x: number; y: number }[] = [];
    drive(at, 0, 12, watched, all);
    expect(Math.hypot(all[all.length - 1].x - back[0].x, all[all.length - 1].y - back[0].y)).toBeLessThan(1e-6);
  });
});

// What a layer costs the renderer: a pass per mesh shown, two when it casts a shadow (as tests/station-budget.test.ts).
function draws(root: THREE.Object3D): { draws: number; by: string[] } {
  let n = 0;
  const by: string[] = [];
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const passes = (Array.isArray(m.material) ? m.material.length : 1) * (m.castShadow ? 2 : 1);
    n += passes;
    by.push(`${m.name || m.parent?.name}:${passes}`);
  });
  return { draws: n, by };
}

// How opaque a prop is drawn: its first mesh's opacity over the one it was built with.
function shownOpacity(o: THREE.Object3D | undefined): number {
  if (!o || !o.visible) return 0;
  let q = 0;
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (q || !m.isMesh || !m.visible) return;
    const mt = m.material as THREE.Material & { userData: { baseOpacity?: number } };
    q = mt.opacity / (mt.userData.baseOpacity ?? mt.opacity);
  });
  return q;
}

describe("the beach buffet's cost", () => {
  it("draws the whole kiosk at idle within sixteen passes, shadows included", () => {
    const layer = buildPlajBuffet(v);
    PLAJ_STATES.clear();
    layer.update(0, 1 / RATE, []);
    const c = draws(layer.group);
    expect(c.draws, c.by.join(" ")).toBeLessThanOrEqual(16);
  });

  it("has the back fitting draw the kiosk's lit strips where the kiosk's equipment has them", () => {
    const p = stationPlacements().find((x) => x.kind === "plaj bufe arka tezgahi")!;
    const model = DECOR_MODELS[p.kind].build({ w: p.w, d: p.d, glass: p.glass, variant: p.variant });
    model.updateMatrixWorld(true);
    const shown: [number, number, number][] = [];
    model.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh || o.name !== "glow.plaj.buffet.kit") return;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const [x, z] = toWorld(p, c.x, c.z);
      shown.push([x, c.y, z]);
    });
    const want = Object.values(kioskStrips(kioskOf(v)!.kiosk)).map((b) => [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]);
    expect(shown.length).toBe(want.length);
    want.forEach((w, i) => expect(Math.hypot(shown[i][0] - w[0], shown[i][1] - w[1], shown[i][2] - w[2]), `strip ${i}`).toBeLessThan(1e-4));
  });

  it("draws the blender jar and the scoop once at every moment: the kiosk's still copy hands over to the robot's own and back", () => {
    for (const [kind, o] of [
      ["ice_cream_scoop", BEACH_ORDERS.find((x) => x.kind === "ice")!],
      ["bev.jar", ...BEACH_ORDERS.filter((x) => x.kind === "drink" && stationOf(x.drink) === "blender").slice(0, 1)],
    ] as [string, (typeof BEACH_ORDERS)[number]][]) {
      expect(o, kind).toBeTruthy();
      const T = timesOf(o);
      const layer = buildPlajBuffet(v);
      const rest = layer.group.getObjectByName("plaj.buffet.rest")!;
      // The kiosk's still copy: its class meshes drawing the tools' vertices (their whole draw range, the jar's glass in
      // the glass class).
      const glass = layer.group.getObjectByName("plaj.buffet.glass") as THREE.Mesh;
      const still = () => (glass.geometry.drawRange.count >= glass.geometry.getAttribute("position").count ? 1 : 0);
      const copy = () => (rest.visible ? shownOpacity(rest.children.find((c) => c.name.startsWith(name))) : 0);
      const held = layer.group.getObjectByName("held")!;
      const bad: string[] = [];
      const name = buildProp(kind).name;
      let out = 0;
      for (let n = 0; n <= Math.round((T.enter + 4) * RATE); n++) {
        const time = n / RATE;
        PLAJ_STATES.clear();
        PLAJ_STATES.set("plaj_lounger_1", state(plajMove(o), "enter", time, 0, time));
        PLAJ_CLOCK.time = time;
        PLAJ_CLOCK.frame = PLAJ_CLOCK.now;
        layer.update(time, 1 / RATE, []);
        PLAJ_CLOCK.now++;
        const robot = held.children.filter((c) => c.visible && c.name.startsWith(name)).reduce((a, c) => a + shownOpacity(c), 0);
        if (robot > 0.5) out++;
        const sum = still() + copy() + robot;
        if (Math.abs(sum - 1) > 0.02) bad.push(`${kind} ${sum.toFixed(2)} at ${time.toFixed(2)}`);
      }
      expect(out, `${kind}: the robot never takes it up`).toBeGreaterThan(RATE);
      expect(bad.slice(0, 6)).toEqual([]);
    }
  });
});
