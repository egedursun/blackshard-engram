import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { palmWorld } from "../../src/fx/held";
import { move } from "../../src/anim/kits";
import { DT } from "../../src/anim/kits/workshop/drafting";
import { SY, padAt } from "../../src/anim/kits/workshop/synth";
import { TW } from "../../src/anim/kits/workshop/typewriter";
import { WB, workSpot } from "../../src/anim/kits/workshop/whiteboard";
import { spot } from "../../src/anim/spots";
import { colorOf, glow, holding, marked, near, part, parts, snap, visible, type Snap } from "./beat";

const at = (id: string, t: number) => move(id).enter + t;

function world(o: THREE.Object3D | null): THREE.Vector3 {
  if (!o) return new THREE.Vector3(NaN, NaN, NaN);
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
}

function shown(s: Snap, name: string): number {
  return parts(s, name).filter((o) => o.name === name && visible(o)).length;
}

function palmTo(s: Snap, side: "L" | "R", p: THREE.Vector3): number {
  return palmWorld(s.af, side).distanceTo(p);
}

describe("workshop beats (Ek B)", () => {
  it("artifact_create.typewriter looks up at the ceiling, gets the idea, then types fast on the keys", () => {
    const up = snap("artifact_create.typewriter", at("artifact_create.typewriter", 0.6));
    expect(up.af.frame.look!.p[1]).toBeGreaterThan(2.2);
    expect(marked(snap("artifact_create.typewriter", at("artifact_create.typewriter", 1.4)), "idea")).toBe(true);
    const typing = snap("artifact_create.typewriter", at("artifact_create.typewriter", 2.3));
    const keys = new THREE.Box3().setFromObject(part(typing, "typewriter.keys")!).expandByScalar(0.07);
    expect(keys.containsPoint(palmWorld(typing.af, "L")) || keys.containsPoint(palmWorld(typing.af, "R"))).toBe(true);
    expect(visible(part(typing, "typewriter.ink"))).toBe(true);
  });

  it("artifact_view.typewriter takes the page out and reviews it standing while the lamp lights", () => {
    const V = TW.view;
    const before = glow(part(snap("artifact_view.typewriter", at("artifact_view.typewriter", 0.3)), "glow.bulb"));
    const s = snap("artifact_view.typewriter", at("artifact_view.typewriter", (V.lift + V.hold) / 2 + 0.3));
    expect(holding(s, "page")).toBe(true);
    expect(visible(part(s, "typewriter.page"))).toBe(false);
    expect(s.af.pose.hips[1]).toBeGreaterThan(-0.1);
    expect(glow(part(s, "glow.bulb"))).toBeGreaterThan(before + 0.8);
  });

  it("artifact_str_replace.typewriter backs the carriage up with backspace, then types the new text", () => {
    const R = TW.replace;
    const x = (t: number) => part(snap("artifact_str_replace.typewriter", at("artifact_str_replace.typewriter", t)), "carriage")!.position.x;
    const start = x(R.erase[0] - 0.1);
    const erased = x(R.erase[1] + 0.05);
    const retyped = x(R.type[1] + 0.05);
    expect(erased).toBeGreaterThan(start + 0.005);
    expect(retyped).toBeLessThan(erased - 0.005);
  });

  it("artifact_insert.typewriter types a page, pulls it and slips it into the lifted deck", () => {
    const I = TW.insert;
    const carry = snap("artifact_insert.typewriter", at("artifact_insert.typewriter", I.tuck[0]));
    expect(holding(carry, "page", "R")).toBe(true);
    expect(world(part(carry, "desk.stack")).y).toBeGreaterThan(0.12);
    const tucked = snap("artifact_insert.typewriter", at("artifact_insert.typewriter", I.down[0]));
    expect(visible(part(tucked, "fx.deck.page"))).toBe(true);
    expect(holding(tucked, "page")).toBe(false);
  });

  it("artifact_list.typewriter lifts the deck, thumbs its edge fast and pulls one page out", () => {
    const L = TW.list;
    const flipped = (t: number) => {
      const s = snap("artifact_list.typewriter", at("artifact_list.typewriter", t));
      expect(world(part(s, "desk.stack")).y).toBeGreaterThan(0.12);
      return part(s, "desk.stack")!.children.map((c) => c.rotation.x.toFixed(2)).join();
    };
    expect(flipped(L.riffle[0] + 0.1)).not.toBe(flipped(L.riffle[0] + 0.3));
    expect(holding(snap("artifact_list.typewriter", at("artifact_list.typewriter", (L.read[0] + L.read[1]) / 2)), "page", "R")).toBe(true);
  });

  it("artifact_export.typewriter feeds the page into the side slot and a disk comes out the other end", () => {
    const E = TW.export;
    const feed = snap("artifact_export.typewriter", at("artifact_export.typewriter", E.over));
    expect(holding(feed, "page", "R")).toBe(true);
    expect(visible(part(feed, "fx.slot"))).toBe(true);
    expect(visible(part(feed, "fx.slot.disk"))).toBe(false);
    const out = snap("artifact_export.typewriter", at("artifact_export.typewriter", E.disk[1] + 0.1));
    expect(visible(part(out, "fx.slot.disk"))).toBe(true);
    expect(part(out, "fx.slot.disk")!.position.z).toBeGreaterThan(TW.slot.d / 2);
  });

  it("artifact_create.whiteboard draws boxes and arrows with text, and the strokes fade on a cut", () => {
    const C = WB.create;
    const count = (s: Snap) => part(s, "fx.drawn")!.children.filter((c) => c.visible).length;
    const early = count(snap("artifact_create.whiteboard", at("artifact_create.whiteboard", C.draw[0] + 0.5)));
    const late = snap("artifact_create.whiteboard", at("artifact_create.whiteboard", C.draw[1]));
    expect(holding(late, "marker", "R")).toBe(true);
    expect(shown(late, "fx.drawn")).toBe(1);
    expect(count(late)).toBeGreaterThan(early + 5);
    const stop = at("artifact_create.whiteboard", C.draw[1]);
    expect(visible(part(snap("artifact_create.whiteboard", stop + 0.15, { stop, cut: true }), "fx.drawn"), 0.6)).toBe(true);
    expect(visible(part(snap("artifact_create.whiteboard", stop + 0.5, { stop, cut: true }), "fx.drawn"), 0.6)).toBe(false);
    expect(visible(part(snap("artifact_create.whiteboard", stop + 1.5, { stop, cut: true }), "fx.drawn"), 0.05)).toBe(false);
  });

  it("artifact_view.whiteboard points at the items in turn with the capped marker", () => {
    const V = WB.view;
    const span = V.loop / V.targets.length;
    const lit = (k: number) => {
      const s = snap("artifact_view.whiteboard", at("artifact_view.whiteboard", k * span + span * 0.6));
      expect(holding(s, "marker", "R")).toBe(true);
      return parts(s, "fx.pointer").findIndex((p) => visible(p, 0.5));
    };
    expect([0, 1, 2, 3].map(lit)).toEqual([0, 1, 2, 3]);
  });

  it("artifact_str_replace.whiteboard strikes the old text in red, the old fades and the new is written beside it", () => {
    const R = WB.replace;
    const s = snap("artifact_str_replace.whiteboard", at("artifact_str_replace.whiteboard", R.strike[1] + 0.05));
    expect(visible(part(s, "fx.strike"))).toBe(true);
    expect(near(colorOf(part(s, "fx.strike")), 0xff5f7e)).toBe(true);
    const later = snap("artifact_str_replace.whiteboard", at("artifact_str_replace.whiteboard", R.write[1]));
    expect(visible(part(later, "fx.veil"), 0.6)).toBe(true);
    expect(visible(part(later, "fx.fresh"))).toBe(true);
  });

  it("artifact_insert.whiteboard writes the item on a card and sticks it on the board with a magnet", () => {
    const I = WB.insert;
    const writing = snap("artifact_insert.whiteboard", at("artifact_insert.whiteboard", (I.write[0] + I.write[1]) / 2));
    expect(holding(writing, "card")).toBe(true);
    expect(visible(part(writing, "fx.card"))).toBe(false);
    const stuck = snap("artifact_insert.whiteboard", at("artifact_insert.whiteboard", I.magnet + 0.2));
    expect(visible(part(stuck, "fx.card"))).toBe(true);
    expect(visible(part(stuck, "fx.magnet"))).toBe(true);
  });

  it("artifact_list.whiteboard turns the board on its axis and an older writing shows after each turn", () => {
    const L = WB.list;
    const mid = snap("artifact_list.whiteboard", at("artifact_list.whiteboard", (L.spin[0] + L.spin[1]) / 2));
    expect(Math.abs(part(mid, "fx.board.pivot")!.rotation.x)).toBeGreaterThan(1.2);
    const second = snap("artifact_list.whiteboard", at("artifact_list.whiteboard", WB.list.loop + 0.3));
    expect(shown(second, "fx.page")).toBeGreaterThan(0);
    expect(mid.af.pose.hips[1]).toBeGreaterThan(-0.1);
  });

  it("artifact_export.whiteboard steps back, photographs the board with a flash and a photo card comes out", () => {
    const E = WB.export;
    const w = workSpot(spot("whiteboard_1"));
    const flash = snap("artifact_export.whiteboard", at("artifact_export.whiteboard", E.flash + 0.05));
    expect(Math.hypot(flash.af.x - w.x, flash.af.y - w.y)).toBeGreaterThan(0.4);
    expect(holding(flash, "camera")).toBe(true);
    expect(visible(part(flash, "fx.flash"))).toBe(true);
    const card = snap("artifact_export.whiteboard", at("artifact_export.whiteboard", E.eject[1]));
    expect(holding(card, "photo")).toBe(true);
  });

  it("draw leans over the table to draw with the pencil and straightens back to look", () => {
    const W = DT.draw;
    const drawing = snap("draw", at("draw", (W.strokes[0] + W.strokes[1]) / 2));
    const looking = snap("draw", at("draw", (W.step[1] + W.come[0]) / 2));
    expect(holding(drawing, "pencil", "R")).toBe(true);
    expect(visible(part(drawing, "fx.sketch"))).toBe(true);
    expect(drawing.af.pose.joints.hips[0]).toBeGreaterThan(looking.af.pose.joints.hips[0] + 0.25);
  });

  it("drawing_search opens the wide drawer and lifts the corners of the drawings", () => {
    const S = DT.search;
    const z0 = part(snap("drawing_search", at("drawing_search", 0.1)), "drafting.drawer")!.position.z;
    const open = snap("drawing_search", at("drawing_search", S.lift[0] + 0.2));
    expect(part(open, "drafting.drawer")!.position.z).toBeGreaterThan(z0 + 0.3);
    expect(Math.min(...parts(open, "fx.drawer.sheet").map((o) => o.rotation.x))).toBeLessThan(-0.3);
    expect(open.af.pose.hips[1]).toBeLessThan(-0.12);
  });

  it("drawing_list spreads the drawings one by one as overlapping squares", () => {
    const L = DT.list;
    const n = (k: number) => shown(snap("drawing_list", at("drawing_list", L.first + k * L.each + L.carry)), "fx.square");
    expect([0, 1, 2, 3].map(n)).toEqual([1, 2, 3, 4]);
  });

  it("drawing_view pins the drawing, pulls the lamp over it and the prompt appears at its edge", () => {
    const V = DT.view;
    const pinned = snap("drawing_view", at("drawing_view", V.pinL + 0.2));
    expect(shown(pinned, "fx.pin")).toBe(2);
    const swing0 = part(pinned, "lamp.shade")!.parent!.rotation.y;
    const lit = snap("drawing_view", at("drawing_view", V.text[1]));
    expect(Math.abs(part(lit, "lamp.shade")!.parent!.rotation.y - swing0)).toBeGreaterThan(0.3);
    expect(visible(part(lit, "fx.pool"), 0.2)).toBe(true);
    expect(visible(part(lit, "fx.prompt"))).toBe(true);
  });

  it("compose plays with both hands, leans to the mic to sing and the lights pulse with the rhythm", () => {
    const C = SY.compose;
    const led = (s: Snap) => Math.max(...parts(s, "fx.led").map((p) => glow(p)));
    const off = led(snap("compose", at("compose", (C.chords[1] + C.chords[2]) / 2 + 0.02)));
    const chord = snap("compose", at("compose", C.chords[1] + 0.05));
    expect(led(chord)).toBeGreaterThan(off + 1);
    const pad = SY.keyZ;
    const keyAt = (x: number) => new THREE.Vector3(...spot("synthesizer_1").model(x, SY.keyUp + 0.9, pad));
    expect(palmTo(chord, "L", keyAt(C.chordL))).toBeLessThan(0.12);
    expect(palmTo(chord, "R", keyAt(C.chordR))).toBeLessThan(0.12);
    const sing = snap("compose", at("compose", (C.sing[0] + C.sing[1]) / 2));
    const mic = world(part(sing, "mic.body"));
    const head = new THREE.Vector3(sing.af.x, 1.6, sing.af.y);
    const rest = new THREE.Vector3(chord.af.x, 1.6, chord.af.y);
    expect(head.distanceTo(mic)).toBeLessThan(rest.distanceTo(mic) - 0.1);
    expect(glow(part(sing, "glow.mic"))).toBeGreaterThan(0.5);
  });

  it("song_search turns the big dial, tunes flick by on the screen and it stops on the right one", () => {
    const Q = SY.search;
    const a = part(snap("song_search", at("song_search", Q.turn[0] + 0.3)), "synth.dial")!.rotation.y;
    const b = part(snap("song_search", at("song_search", Q.turn[0] + 0.9)), "synth.dial")!.rotation.y;
    expect(Math.abs(a - b)).toBeGreaterThan(1);
    const found = snap("song_search", at("song_search", Q.turn[1] + 0.3));
    expect(visible(part(found, "fx.found"), 0.2)).toBe(true);
  });

  it("song_list lights the record keys from newest to oldest and the finger follows", () => {
    const L = SY.list;
    const n = SY.pads.n;
    const step = (L.to - L.from) / n;
    for (const j of [0, 2, 5]) {
      const s = snap("song_list", at("song_list", L.from + j * step + step * 0.4));
      const lit = parts(s, "fx.record").map((p) => glow(p) > 1);
      expect(lit.filter(Boolean).length).toBe(j + 1);
      expect(lit[n - 1 - j]).toBe(true);
      const [x, z] = padAt(n - 1 - j);
      expect(palmTo(s, "L", new THREE.Vector3(...spot("synthesizer_1").model(x, 0.9, z)))).toBeLessThan(0.2);
    }
  });

  it("song_open opens the record, taps the foot to the tempo light and the lyrics scroll on the screen", () => {
    const O = SY.open;
    const beat = O.press + 0.45 + 2 * O.tap + O.tap * 0.35;
    const offBeat = snap("song_open", at("song_open", beat + O.tap * 0.5));
    const dim = glow(part(offBeat, "fx.tempo"));
    const on = snap("song_open", at("song_open", beat));
    expect(glow(parts(on, "fx.record")[O.pad])).toBeGreaterThan(1);
    expect(glow(part(on, "fx.tempo"))).toBeGreaterThan(dim + 1);
    expect(on.af.frame.feet.R!.p[1]).toBeGreaterThan(offBeat.af.frame.feet.R!.p[1] + 0.02);
    expect(shown(on, "fx.lyric")).toBeGreaterThan(1);
  });
});
