import { describe, expect, it } from "vitest";
import type { FxState } from "../../src/anim/kits/types";
import { BEACH_ORDERS, plajMove, timesOf } from "../../src/anim/kits/plaj/buffet-plan";
import { PLAJ_CLOCK, PLAJ_STATES } from "../../src/anim/kits/plaj/states";
import { station } from "../../src/station/layout";
import { buildPlajBuffet } from "../../src/station/plaj/buffet";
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
