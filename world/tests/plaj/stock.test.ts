import "./fixture";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { PLAJ_STATES, plajNow, setPlajCastle } from "../../src/anim/kits/plaj/states";
import { READ_TRIP } from "../../src/anim/kits/plaj/lounge";
import { TOWEL_TRIP } from "../../src/anim/kits/plaj/towel";
import { CASTLE, CASTLE_TRIP, PIECES, builtAt, shownAt } from "../../src/anim/kits/plaj/castle";
import { heldMatrix } from "../../src/fx/held";
import { station } from "../../src/station/layout";
import { buildPlajStock } from "../../src/station/plaj/stock";
import type { TripTimes } from "../../src/anim/kits/plaj/trip";
import { runFor } from "../anim/harness";
import { SKIP, STONE_SLOTS } from "../../src/anim/kits/plaj/skip";

// The beach's stock hands over to the hand in one crossfade at one place: at the frame the hand closes on the book,
// the top towel, or the pail, the held copy stands where the stock copy stood, and while one fades in the other fades
// out by the same amount; the shelf, the shelf and the rack show their copy again from the frame it is let go.
const venue = station.venues.find((v) => v.id === "plaj")!;

// `loop`: the take is in the loop (a stone a throw), not the enter; `returns`: the copy comes back to its place (a
// thrown stone does not).
type Case = { move: string; item: string; trip: TripTimes; kind: RegExp; stock: RegExp; loop?: boolean; returns?: boolean };
const CASES: Case[] = [
  { move: "read.plaj_lounger", item: "plaj_lounger_1", trip: READ_TRIP, kind: /^book/, stock: /\.book$/ },
  { move: "plaj_towel", item: "plaj_towel_1", trip: TOWEL_TRIP, kind: /^plaj\.towel\.(roll|panel)$/, stock: /\.towel\.3$/ },
  { move: "plaj_sandcastle", item: "plaj_sandcastle_1", trip: CASTLE_TRIP, kind: /^plaj\.pail$/, stock: /\.pail$/ },
  { move: "plaj_skip", item: "plaj_skip_1", trip: { grip: SKIP.grip } as TripTimes, kind: /^plaj\.stone$/, stock: /^plaj\.stones\.current$/, loop: true, returns: false },
];

// A copy at rest is drawn in the stock's merged rest mesh (its own mesh hidden): it shows in full when that mesh does.
function opacityOf(o: THREE.Object3D): number {
  if (o.userData.atRest) {
    let root: THREE.Object3D = o;
    while (root.parent) root = root.parent;
    const rest = root.getObjectByName("plaj.stock.rest");
    return rest?.visible ? 1 : 0;
  }
  let op = 0;
  o.traverse((m) => {
    const mat = (m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (mat && "opacity" in mat) op = Math.max(op, mat.transparent ? mat.opacity : 1);
  });
  return o.visible ? op : 0;
}

describe("beach stock hand-overs", () => {
  for (const c of CASES) {
    it(`${c.move}: the held copy takes over in place and the stock copy comes back when it is let go`, () => {
      const m = move(c.move);
      const run = runFor(m, c.item, { stop: m.enter + m.loop * 0.5 });
      const stock = buildPlajStock(venue);
      const problems: string[] = [];
      const at = (t: number) => {
        const af = run.actor.at(t);
        const st = af.items.find((i) => i.id === c.item);
        if (st) PLAJ_STATES.set(c.item, st);
        stock.update(t, 1 / 30, []);
        stock.group.updateMatrixWorld(true);
        const copies: THREE.Object3D[] = [];
        stock.group.traverse((o) => {
          if (c.stock.test(o.name)) copies.push(o);
        });
        const held = af.frame.held.filter((h) => c.kind.test(h.kind));
        return { af, copies, held };
      };
      const grip = c.trip.grip + (c.loop ? m.enter : 0);
      // Just after the grip, inside the crossfade: one copy fading out, its held twin fading in at the same place.
      const mid = at(grip + 0.07);
      const shown = mid.copies.reduce((a, o) => Math.max(a, opacityOf(o)), 0);
      const inHand = mid.held.reduce((a, h) => Math.max(a, h.opacity), 0);
      if (Math.abs(shown + inHand - 1) > 0.05) problems.push(`at the grip the stock shows ${shown.toFixed(2)} and the hand ${inHand.toFixed(2)}`);
      if (mid.held.length && mid.copies.length) {
        const p = new THREE.Vector3().setFromMatrixPosition(heldMatrix(mid.af, mid.held[0]));
        const best = Math.min(...mid.copies.map((o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).distanceTo(p)));
        if (best > 0.01) problems.push(`the held copy is ${best.toFixed(3)} m from the stock copy at the grip`);
      } else problems.push(`no copies to compare (${mid.copies.length} stock, ${mid.held.length} held)`);
      // Long after the take, the stock copy is gone; at the end, back.
      const away = at(c.loop ? grip + 0.6 : m.enter + 1);
      if (away.copies.some((o) => opacityOf(o) > 0.01)) problems.push("the stock copy still shows while it is in hand");
      const back = at(run.end - 0.05);
      if (c.returns !== false && !back.copies.some((o) => opacityOf(o) > 0.99)) problems.push("the stock copy is not back when it has been put back");
      PLAJ_STATES.delete(c.item);
      expect(problems).toEqual([]);
    });
  }
});

describe("the sandcastle's pieces", () => {
  it("count from their loop's start, show from the pail's lift, and never exceed what the build made", () => {
    expect(builtAt(0)).toEqual({ pieces: 1, walls: 0 });
    expect(builtAt(CASTLE.loop * 6 + 1)).toEqual({ pieces: PIECES.length, walls: 4 });
    expect(shownAt(CASTLE.lift[0] - 0.01, CASTLE.loop * 10).towers).toBe(0);
    expect(shownAt(CASTLE.lift[0] + 0.01, CASTLE.loop * 10).towers).toBe(1);
    expect(shownAt(CASTLE.loop * 3 + CASTLE.lift[0] + 0.01, CASTLE.loop * 1.5).towers).toBe(2);
    expect(shownAt(CASTLE.loop * 20, CASTLE.loop * 20)).toEqual({ towers: PIECES.length - 1, walls: 4 });
  });
});

describe("the sandcastle after its build", () => {
  const count = (stock: ReturnType<typeof buildPlajStock>) => {
    let n = 0;
    stock.group.traverse((o) => {
      if (o.name === "plaj.castle") n = (o as THREE.InstancedMesh).count;
    });
    return n;
  };
  it("stands from the server's castle, and once its time is up goes only when its place is out of view", () => {
    const stock = buildPlajStock(venue);
    const now = plajNow();
    setPlajCastle({ item: "plaj_sandcastle_1", built_at: now - 1000, until: now + 60_000, ran_ms: 120_000, loop_ms: CASTLE.loop * 8 * 1000 }, 0);
    stock.moving(() => true);
    stock.update(0, 1 / 30, []);
    const full = count(stock);
    expect(full).toBeGreaterThan(PIECES.length);
    // Its time up, it still stands while its place is seen.
    setPlajCastle({ item: "plaj_sandcastle_1", built_at: now - 8_000_000, until: now - 1000, ran_ms: 120_000, loop_ms: CASTLE.loop * 8 * 1000 }, 0);
    stock.moving(() => true);
    stock.update(1, 1 / 30, []);
    expect(count(stock)).toBe(full);
    // Out of view, it is gone, and stays gone when the camera comes back.
    stock.moving(() => false);
    stock.update(2, 1 / 30, []);
    expect(count(stock)).toBe(0);
    stock.moving(() => true);
    stock.update(3, 1 / 30, []);
    expect(count(stock)).toBe(0);
    setPlajCastle(null, 0);
  });
});

describe("the stock layer's cost", () => {
  it("draws its idle stock in one mesh: every copy and every stone at rest merged together", () => {
    const stock = buildPlajStock(venue);
    setPlajCastle(null, 0);
    stock.moving(() => true);
    stock.update(0, 1 / 30, []);
    stock.group.updateMatrixWorld(true);
    const shown: string[] = [];
    stock.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (let q: THREE.Object3D | null = m; q; q = q.parent) if (!q.visible) return;
      shown.push(m.name);
    });
    expect(shown).toEqual(["plaj.stock.rest"]);
    // The merged mesh holds every copy at rest (the book, the towels under the top one, the top towel, the pail and
    // spade) and both layers of the crate's stones.
    const count = (name: string) => ((stock.group.getObjectByName(name) as THREE.Mesh).geometry.getAttribute("position").count);
    const copies = ["stock.plaj_book_shelf_1.book", "stock.plaj_towel_shelf_1.towels", "stock.plaj_towel_shelf_1.towel.3", "stock.plaj_toy_rack_1.pail"];
    const stones = count("plaj.stones") * STONE_SLOTS.length * 2;
    expect(count("plaj.stock.rest")).toBe(copies.reduce((a, n) => a + count(n), 0) + stones);
  });
});
