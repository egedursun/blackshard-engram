import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BOARD } from "../../src/items/chores";
import { MATTRESS_TOP } from "../../src/items/private/bedroom";
import { IRON } from "../../src/anim/kits/chores/linen/board";
import { MAKE_BED, MAKE_MARKS, MAKE_ROUTES } from "../../src/anim/kits/chores/linen/bed";
import { CLEAN_MARKS, toolsHeld } from "../../src/anim/kits/chores/linen/bath";
import { LAUNDRY_MARKS, laundryShown } from "../../src/anim/kits/chores/linen/laundry";
import { BOARD_WORK } from "../../src/anim/kits/chores/linen/board";
import { move } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { cutSeconds } from "../../src/anim/play";
import { loopAt, part, snap, visible } from "./beat";
import { runFor } from "./harness";

const BODIES = ["male", "female"] as const;
const LIFT = 0.25;
const CONTACT = 0.01;
const BEDDING = /^(bed\.(duvet|throw)|fx\.bed\.roll)$/;
const STOP = 0.6;

function inside(p: { x: number; y: number }, b: number[]): boolean {
  return p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3];
}

function drawn(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

function fromBox(b: [number, number, number, number], p: { x: number; y: number }): number {
  return Math.hypot(Math.max(b[0] - p.x, 0, p.x - b[2]), Math.max(b[1] - p.y, 0, p.y - b[3]));
}

function heldOf(s: ReturnType<typeof snap>, kind: string) {
  return s.af.held.find((h) => h.kind === kind && h.opacity > 0.5);
}

describe("linen chores", () => {
  it("irons with the iron flat on the board, takes it from its rest and puts it back", () => {
    const top = BOARD.top + BOARD_WORK.shirt.t;
    for (const body of BODIES)
      for (const k of [0.05, 0.3, 0.55, 0.8]) {
        const s = snap("iron", loopAt("iron", k), { body });
        const iron = heldOf(s, "iron");
        expect(iron, `${body} ${k}`).toBeDefined();
        expect(Math.abs(iron!.at![1] - top), `${body} ${k} height`).toBeLessThan(0.005);
        expect(Math.abs(iron!.rot![0]) + Math.abs(iron!.rot![2]), `${body} ${k} flat`).toBeLessThan(1e-6);
        expect(visible(part(s, "board.iron"))).toBe(false);
      }
    const before = snap("iron", IRON.enterMarks[1] * 0.5);
    expect(visible(part(before, "board.iron"))).toBe(true);
    const m = move("iron");
    const stop = m.enter + m.loop * 0.4;
    const cut = snap("iron", stop + cutSeconds(m) + 0.05, { stop, cut: true });
    expect(cut.af.held.filter((h) => h.opacity > 0.01)).toEqual([]);
    expect(visible(part(cut, "board.iron"))).toBe(true);
  });

  it("takes the clothes out of the basket, loads them into the drum and spins them", () => {
    const M = LAUNDRY_MARKS.marks;
    const basket = copiesOf("laundry_basket")[0];
    const lifted = snap("laundry", M[3] - 0.05);
    const bundle = heldOf(lifted, "laundry_bundle");
    expect(bundle).toBeDefined();
    expect(Math.hypot(bundle!.at![0] - basket.stand.x, bundle!.at![2] - basket.stand.y)).toBeLessThan(0.8);
    const washer = copiesOf("washing_machine")[0];
    const loading = snap("laundry", M[7] + (M[8] - M[7]) * 0.5);
    const inHands = heldOf(loading, "laundry_bundle");
    expect(inHands).toBeDefined();
    expect(Math.hypot(inHands!.at![0] - washer.place.x, inHands!.at![2] - washer.place.z)).toBeLessThan(0.6);
    expect(laundryShown({ move: "laundry", phase: "enter", t: M[7] + 0.1, cut: false, k: 0, stopped: null }).door).toBeGreaterThan(0.5);
    const loaded = snap("laundry", M[8] - 0.02);
    expect(loaded.af.held.filter((h) => h.kind === "laundry_bundle" && h.opacity > 0.3)).toEqual([]);
    expect(laundryShown({ move: "laundry", phase: "enter", t: M[9] + 0.05, cut: false, k: 0, stopped: null }).door).toBe(0);
    const za = part(snap("laundry", loopAt("laundry", 0.1)), "washer.spin")!.rotation.z;
    const zb = part(snap("laundry", loopAt("laundry", 0.35)), "washer.spin")!.rotation.z;
    expect(za).not.toBeCloseTo(zb, 2);
  });

  it("puts the spray and the brush back on the basket caddy when cut, and holds them only while cleaning", () => {
    const m = move("clean_bathroom");
    const E = CLEAN_MARKS.enter;
    expect(visible(part(snap("clean_bathroom", E[1] * 0.5), "basket.spray"))).toBe(true);
    const working = snap("clean_bathroom", loopAt("clean_bathroom", 0.4));
    expect(visible(part(working, "basket.spray"))).toBe(false);
    expect(visible(part(working, "basket.brush"))).toBe(false);
    expect(heldOf(working, "spray_bottle")).toBeDefined();
    expect(heldOf(working, "scrub_brush")).toBeDefined();
    for (const stop of [m.enter * 0.6, m.enter + m.loop * 0.5]) {
      const end = snap("clean_bathroom", stop + cutSeconds(m) + 0.05, { stop, cut: true });
      expect(end.af.held.filter((h) => h.opacity > 0.01), `cut at ${stop.toFixed(2)}`).toEqual([]);
      expect(visible(part(end, "basket.spray")), `cut at ${stop.toFixed(2)}`).toBe(true);
      expect(visible(part(end, "basket.brush")), `cut at ${stop.toFixed(2)}`).toBe(true);
      expect(toolsHeld({ move: "clean_bathroom", phase: "idle", t: 0, cut: true, k: 1, stopped: null })).toBe(false);
    }
    const done = runFor(m, copiesOf("laundry_basket")[0].id, { loops: 1 });
    const last = done.actor.at(done.end);
    const b = copiesOf("laundry_basket")[0];
    expect(Math.hypot(last.x - b.stand.x, last.y - b.stand.y)).toBeLessThan(0.05);
  });

  it("makes the bed standing beside it, with the palms on the duvet while pulling and smoothing and on the pillows, never on the mattress", () => {
    const m = move("make_bed");
    const bed = copiesOf("bed")[0];
    const box = bed.box;
    const over = (p: number[]) => p[0] > box[0] && p[0] < box[2] && p[2] > box[1] && p[2] < box[3];
    const top = MATTRESS_TOP;
    const E = MAKE_MARKS.enter;
    const X = MAKE_MARKS.exit;
    const L = MAKE_BED.marks;
    const working: number[] = [];
    for (let t = E[3]; t <= E[5]; t += 0.05) working.push(t);
    for (let t = m.enter + L[1]; t <= m.enter + L[6]; t += 0.05) working.push(t);
    const plumping = [X[4] + 0.2, X[4] + 0.9, X[5] - 0.2];
    for (const body of BODIES) {
      const run = runFor(m, bed.id, { body, loops: 1 });
      for (let t = 0; t <= run.end; t += 0.1) {
        const a = run.actor.at(t);
        expect(a.rootY, `${body} stays on the floor at ${t.toFixed(1)}`).toBe(0);
        expect(a.pose.hips[1], `${body} stands at ${t.toFixed(1)}`).toBeGreaterThan(-0.12);
        expect(inside({ x: a.x, y: a.y }, box), `${body} stays off the bed at ${t.toFixed(1)}`).toBe(false);
      }
      for (const t of working) {
        const s = snap("make_bed", t, { body, stop: m.enter + m.loop });
        const boxes: THREE.Box3[] = [];
        s.live!.root.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && BEDDING.test(o.name) && drawn(o)) boxes.push(new THREE.Box3().setFromObject(o));
        });
        for (const side of ["L", "R"] as const) {
          const h = s.af.frame.hands[side]!;
          const palm = new THREE.Vector3(h.p[0], h.p[1] + (s.af.frame.rootY ?? 0) - MAKE_BED.hand, h.p[2]);
          const gap = Math.min(...boxes.map((b) => b.distanceToPoint(palm)));
          expect(gap, `${body} ${side} palm touches the bedding at ${t.toFixed(2)}`).toBeLessThanOrEqual(CONTACT);
          expect(over(h.p), `${body} ${side} over the bed at ${t.toFixed(2)}`).toBe(true);
        }
      }
      for (const t of plumping.map((u) => m.enter + m.loop + u)) {
        const s = snap("make_bed", t, { body, stop: m.enter + m.loop });
        for (const side of ["L", "R"] as const) {
          const h = s.af.frame.hands[side]!;
          const y = h.p[1] + (s.af.frame.rootY ?? 0);
          expect(y, `${body} ${side} above the bedding at ${t.toFixed(2)}`).toBeGreaterThan(top);
          expect(y, `${body} ${side} on the bedding at ${t.toFixed(2)}`).toBeLessThan(top + LIFT);
          expect(over(h.p), `${body} ${side} over the bed at ${t.toFixed(2)}`).toBe(true);
        }
      }
    }
    const run = runFor(m, bed.id, { loops: 1 });
    expect(Math.hypot(run.actor.at(0).x - bed.stand.x, run.actor.at(0).y - bed.stand.y)).toBeLessThan(0.01);
    const loop = run.actor.at(m.enter + m.loop / 2);
    expect(loop.x < box[0] || loop.x > box[2], "the loop is on the far side of the bed").toBe(true);
    expect(Math.hypot(loop.x - bed.stand.x, loop.y - bed.stand.y)).toBeGreaterThan(box[2] - box[0]);
    const alt = bed.alt!;
    expect(Math.hypot(run.actor.at(run.end).x - alt.stand.x, run.actor.at(run.end).y - alt.stand.y)).toBeLessThan(0.05);
    for (const path of [MAKE_ROUTES.there, MAKE_ROUTES.back])
      for (let n = 1; n < path.length; n++)
        for (let q = 0; q <= 1; q += 0.05) {
          const p = { x: path[n - 1].x + (path[n].x - path[n - 1].x) * q, y: path[n - 1].y + (path[n].y - path[n - 1].y) * q };
          expect(inside(p, box), `walk crosses the bed at ${p.x.toFixed(2)},${p.y.toFixed(2)}`).toBe(false);
        }
  });

  it("visits its stops in order and keeps single-stop moves at their item", () => {
    expect(move("laundry").stops).toEqual(["laundry_basket", "washing_machine"]);
    expect(move("clean_bathroom").stops).toEqual(["laundry_basket", "shower", "laundry_basket"]);
    expect(move("make_bed").stops).toEqual(["bed", "bed.alt"]);
    for (const id of ["fold", "iron"]) expect(move(id).stops ?? [], id).toEqual([]);
    const basket = copiesOf("laundry_basket")[0];
    const washer = copiesOf("washing_machine")[0];
    const shower = copiesOf("shower")[0];
    const lr = runFor(move("laundry"), washer.id, { loops: 1 });
    const l0 = lr.actor.at(0);
    expect(Math.hypot(l0.x - basket.stand.x, l0.y - basket.stand.y)).toBeLessThan(0.05);
    const lw = lr.actor.at(move("laundry").enter + 0.5);
    expect(fromBox(washer.box, lw), "at the washer").toBeLessThan(STOP);
    const cr = runFor(move("clean_bathroom"), basket.id, { loops: 1 });
    const c0 = cr.actor.at(0);
    expect(Math.hypot(c0.x - basket.stand.x, c0.y - basket.stand.y)).toBeLessThan(0.05);
    const cs = cr.actor.at(move("clean_bathroom").enter + 0.5);
    expect(fromBox(shower.box, cs), "at the shower").toBeLessThan(STOP);
  });
});
