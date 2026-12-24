import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { palmWorld } from "../../src/fx/held";
import { colorOf, glow, holding, loopAt, near, snap, visible, type Snap } from "./beat";

function all(s: Snap, name: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  s.live?.root.traverse((o) => {
    if (o.name === name) out.push(o);
  });
  return out;
}

function one(s: Snap, name: string): THREE.Object3D {
  const o = all(s, name)[0];
  if (!o) throw new Error(`no ${name}`);
  return o;
}

function world(o: THREE.Object3D): THREE.Vector3 {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
}

function head(s: Snap): THREE.Vector3 {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(s.af.x, s.af.rootY, s.af.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.af.heading), new THREE.Vector3(1, 1, 1));
  return new THREE.Vector3().setFromMatrixPosition(s.af.skeleton.head).applyMatrix4(m);
}

function heldAt(s: Snap, kind: string): THREE.Vector3 | null {
  const h = s.held.shown().find((x) => x.kind === kind && x.opacity > 0.5);
  return h ? h.position.clone() : null;
}

describe("review room beats", () => {
  it("received_search turns the dial while capsules pass up the tube and the found one stops amber", () => {
    const a = snap("received_search", loopAt("received_search", 0) + 1.0);
    expect(Math.abs(one(a, "fx.dial").rotation.z)).toBeGreaterThan(0.3);
    expect(all(a, "fx.pipecap").some((c) => visible(c))).toBe(true);
    const b = snap("received_search", loopAt("received_search", 0) + 2.5);
    const stopped = all(b, "fx.pipecap").filter((c) => visible(c) && near(colorOf(c), 0xfbbf24));
    expect(stopped).toHaveLength(1);
    expect(glow(stopped[0])).toBeGreaterThan(2);
  });

  it("received_list places capsules into the slots from newest to oldest", () => {
    const at = loopAt("received_list", 0);
    const carry = snap("received_list", at + 0.45);
    const palm = palmWorld(carry.af, "L");
    expect(all(carry, "fx.slotcap").some((c) => visible(c) && world(c).distanceTo(palm) < 0.25)).toBe(true);
    const done = snap("received_list", at + 3.1);
    const caps = all(done, "fx.slotcap").slice(0, 4);
    const tones = [0x22d3ee, 0x34d399, 0xc4b5fd, 0x8b6cff];
    caps.forEach((c, i) => {
      expect(visible(c)).toBe(true);
      expect(near(colorOf(c), tones[i])).toBe(true);
    });
    const glows = caps.map((c) => glow(c));
    for (let i = 1; i < 4; i++) expect(glows[i]).toBeLessThan(glows[i - 1]);
  });

  it("received_read takes the capsule from the chamber, opens it and reads the card", () => {
    const at = loopAt("received_read", 0);
    const start = snap("received_read", at + 0.05);
    expect(heldAt(start, "mail_capsule")).toBeNull();
    const s = snap("received_read", at + 1.9);
    expect(holding(s, "mail_capsule_open", "R")).toBe(true);
    expect(holding(s, "mail_card", "L")).toBe(true);
  });

  it("file_send drops a pink capsule down the tube and the agent takes it", () => {
    const at = loopAt("file_send", 0);
    const fall = snap("file_send", at + 0.6);
    const cap = one(fall, "fx.arrive");
    expect(visible(cap)).toBe(true);
    expect(near(colorOf(cap), 0xf472b6)).toBe(true);
    const y0 = world(cap).y;
    const later = snap("file_send", at + 1.0);
    expect(world(one(later, "fx.arrive")).y).toBeLessThan(y0);
    const take = snap("file_send", at + 1.8);
    expect(holding(take, "mail_capsule_new", "R")).toBe(true);
    expect(visible(one(take, "fx.arrive"))).toBe(false);
  });

  it("image_search lifts the stacked images and looks under them", () => {
    const rest = snap("image_search", loopAt("image_search", 0) + 0.1);
    expect(Math.abs(one(rest, "fx.flap2").rotation.x)).toBeLessThan(0.05);
    const s = snap("image_search", loopAt("image_search", 0) + 1.2);
    expect(one(s, "fx.flap2").rotation.x).toBeLessThan(-1);
  });

  it("image_list swipes the scattered images into a neat order", () => {
    const spread = (s: Snap) => Array.from({ length: 9 }, (_, i) => Math.abs(one(s, `fx.card${i}`).rotation.z)).reduce((a, b) => a + b, 0);
    const scattered = spread(snap("image_list", loopAt("image_list", 0) + 0.1));
    const aligned = spread(snap("image_list", loopAt("image_list", 0) + 2.7));
    expect(scattered).toBeGreaterThan(0.3);
    expect(aligned).toBeLessThan(0.01);
  });

  it("image_view takes an image to the face and puts it back", () => {
    const at = loopAt("image_view", 0);
    const back = snap("image_view", at + 0.05);
    expect(world(one(back, "fx.viewcard")).distanceTo(head(back))).toBeGreaterThan(0.45);
    const s = snap("image_view", at + 1.25);
    expect(world(one(s, "fx.viewcard")).distanceTo(head(s))).toBeLessThan(0.45);
  });

  it("doc_outline pulls the lens back and lights the headings on a readable page", () => {
    const at = loopAt("doc_outline", 0);
    const dark = snap("doc_outline", at + 0.2);
    const lens0 = one(dark, "reader.lens").position.z;
    const glow0 = Math.max(...all(dark, "fx.heading").filter((h) => visible(h)).map((h) => glow(h)));
    expect(glow0).toBeLessThan(1);
    const lit = snap("doc_outline", at + 2.0);
    expect(visible(one(lit, "fx.page"))).toBe(true);
    const heads = all(lit, "fx.heading").filter((h) => visible(h));
    expect(heads.length).toBeGreaterThan(3);
    expect(Math.max(...heads.map((h) => glow(h)))).toBeGreaterThan(2);
    expect(one(lit, "reader.lens").position.z).toBeGreaterThan(lens0 + 0.03);
  });

  it("doc_search spins the lever fast with a blur, then stops on the found line", () => {
    const at = loopAt("doc_search", 0);
    const fast = snap("doc_search", at + 1.0);
    expect(visible(one(fast, "fx.spin"))).toBe(true);
    expect(visible(one(fast, "fx.blur"))).toBe(true);
    expect(visible(one(fast, "fx.found"))).toBe(false);
    const found = snap("doc_search", at + 2.2);
    expect(visible(one(found, "fx.spin"))).toBe(false);
    expect(visible(one(found, "fx.found"))).toBe(true);
    expect(near(colorOf(one(found, "fx.found")), 0xfbbf24)).toBe(true);
  });

  it("doc_read follows the line with a finger while the other hand advances the strip", () => {
    const at = loopAt("doc_read", 0);
    const a = snap("doc_read", at + 0.3);
    expect(visible(one(a, "fx.caret"))).toBe(true);
    const ca = world(one(a, "fx.caret"));
    const hub0 = one(a, "reader.hub").rotation.y;
    const b = snap("doc_read", at + 0.7);
    const cb = world(one(b, "fx.caret"));
    expect(cb.distanceTo(ca)).toBeGreaterThan(0.05);
    expect(palmWorld(b.af, "R").distanceTo(cb)).toBeLessThan(0.2);
    expect(head(b).distanceTo(cb)).toBeGreaterThan(0.3);
    const c = snap("doc_read", at + 1.15);
    expect(Math.abs(one(c, "reader.hub").rotation.y - hub0)).toBeGreaterThan(1);
  });

  it("listen_audio wears the headphones over the head, closes the eyes and empties the stand", () => {
    const at = loopAt("listen_audio", 0);
    const before = snap("listen_audio", 1.0);
    expect(visible(one(before, "fx.phones"))).toBe(true);
    const nod = snap("listen_audio", at + 0.6);
    const pitch = nod.af.pose.joints.head[0];
    const s = snap("listen_audio", at + 1.0);
    const phones = heldAt(s, "headphones");
    expect(phones).not.toBeNull();
    expect(phones!.distanceTo(head(s))).toBeLessThan(0.05);
    expect(s.af.lids).toBe(1);
    expect(visible(one(s, "fx.phones"))).toBe(false);
    expect(Math.abs(pitch - s.af.pose.joints.head[0])).toBeGreaterThan(0.05);
  });

  it("describe_video presses the button in rhythm and the frame changes on the screen", () => {
    const at = loopAt("describe_video", 0);
    const press = snap("describe_video", at + 0.15);
    const g1 = glow(one(press, "fx.button.cap"));
    expect(palmWorld(press.af, "R").distanceTo(world(one(press, "fx.button.cap")))).toBeLessThan(0.12);
    const c1 = colorOf(one(press, "fx.flash"))!;
    const idle = snap("describe_video", at + 0.7);
    expect(g1).toBeGreaterThan(glow(one(idle, "fx.button.cap")) + 1);
    const next = snap("describe_video", at + 1.35);
    expect(c1.equals(colorOf(one(next, "fx.flash"))!)).toBe(false);
  });

  it("describe_audio splits the waveform into coloured bands and touches them in turn", () => {
    const at = loopAt("describe_audio", 0);
    const s = snap("describe_audio", at + 0.65);
    const bands = all(s, "fx.band").filter((b) => visible(b));
    expect(bands).toHaveLength(4);
    const tones = [0x22d3ee, 0xf472b6, 0x8b6cff, 0x34d399];
    bands.forEach((b, i) => expect(near(colorOf(b), tones[i])).toBe(true));
    expect(bands[0].scale.y).toBeGreaterThan(bands[2].scale.y);
    const later = snap("describe_audio", at + 1.4);
    const lb = all(later, "fx.band");
    expect(lb[2].scale.y).toBeGreaterThan(lb[0].scale.y);
  });

  it("search_video spins the round jog wheel and the film stops on the right frame", () => {
    const at = loopAt("search_video", 0);
    const spin = snap("search_video", at + 1.0);
    expect(Math.abs(one(spin, "fx.jog").rotation.y)).toBeGreaterThan(1);
    expect(palmWorld(spin.af, "R").distanceTo(world(one(spin, "console.jog")))).toBeLessThan(0.15);
    expect(visible(one(spin, "fx.border"))).toBe(false);
    const stop = snap("search_video", at + 2.5);
    expect(visible(one(stop, "fx.border"))).toBe(true);
  });

  it("search_audio scrubs with one ear cup and raises the hand when the sound is heard", () => {
    const at = loopAt("search_audio", 0);
    const s = snap("search_audio", at + 1.0);
    const phones = heldAt(s, "headphones");
    expect(phones).not.toBeNull();
    expect(phones!.distanceTo(head(s))).toBeGreaterThan(0.03);
    expect(holding(s, "headphones", "R", 0.35)).toBe(true);
    const low = palmWorld(s.af, "L").y;
    const up = snap("search_audio", at + 2.5);
    expect(palmWorld(up.af, "L").y).toBeGreaterThan(low + 0.15);
  });
});
