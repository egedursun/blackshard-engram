import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { rootMatrix } from "../../src/anim/frame";
import { TABLE, slotAt } from "../../src/anim/kits/meeting/table";
import { palmWorld } from "../../src/fx/held";
import { colorOf, glow, loopAt, marked, near, parts, snap, visible, type Snap } from "./beat";

function joint(s: Snap, name: string): THREE.Vector3 {
  const m = (s.af.skeleton as unknown as Record<string, THREE.Matrix4>)[name];
  return new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(rootMatrix(s.af.x, s.af.y, s.af.heading, s.af.rootY));
}

function shown(s: Snap, kind: string, min = 0.5): { opacity: number; position: THREE.Vector3 }[] {
  return s.held.shown().filter((h) => h.kind === kind && h.opacity > min);
}

function fx(s: Snap, name: string): THREE.Object3D[] {
  return parts(s, name).filter((o) => o.name === name);
}

function lit(s: Snap, name: string): THREE.Object3D[] {
  return fx(s, name).filter((o) => visible(o));
}

function side(s: Snap, p: THREE.Vector3): number {
  const h = joint(s, "head");
  return (p.x - h.x) * -Math.cos(s.af.heading) + (p.z - h.z) * Math.sin(s.af.heading);
}

const at = (id: string, k: number, cycle = 0) => snap(id, loopAt(id, k / move(id).loop, cycle));

describe("meeting beats (Ek B, obsidian table, phone, robots)", () => {
  it("engram_search spreads a ripple from the palm and silhouettes rise where it touches", () => {
    const a = at("engram_search", 0.9);
    expect(lit(a, "fx.ripple").length).toBeGreaterThan(0);
    const b = at("engram_search", 2.0);
    const figs = lit(b, "fx.figure");
    expect(figs.length).toBe(3);
    const cols = figs.map((f) => colorOf(f));
    expect(cols.some((c) => near(c, 0x8b6cff))).toBe(true);
    expect(cols.some((c) => near(c, 0x22d3ee))).toBe(true);
    expect(cols.some((c) => near(c, 0xf472b6))).toBe(true);
  });

  it("engram_inspect pulls two holograms forward, enlarges them side by side and lights price and description under them", () => {
    const a = at("engram_inspect", 0.2);
    const far = lit(a, "fx.figure");
    expect(far.length).toBe(2);
    expect(Math.max(...far.map((f) => f.position.z))).toBeLessThan(0);
    const b = at("engram_inspect", 2.0);
    const figs = lit(b, "fx.figure");
    expect(figs.length).toBe(2);
    for (const f of figs) {
      expect(f.position.z).toBeGreaterThan(0.2);
      expect(f.scale.x).toBeGreaterThan(1.6);
    }
    expect(Math.sign(figs[0].position.x)).toBe(-Math.sign(figs[1].position.x));
    const labels = lit(b, "fx.label");
    expect(labels.length).toBe(2);
    expect(labels.some((l) => near(colorOf(l.getObjectByName("fx.label.price")), 0xfbbf24))).toBe(true);
  });

  it("engram_card raises a brand coloured card and the hand fans its layers sideways", () => {
    const a = at("engram_card", 1.0);
    expect(lit(a, "fx.card").length).toBe(1);
    const b = at("engram_card", 2.1);
    const layers = fx(b, "fx.card.layer");
    expect(layers.length).toBe(3);
    expect(layers[0].position.x).toBeGreaterThan(layers[1].position.x + 0.03);
    expect(layers[1].position.x).toBeGreaterThan(layers[2].position.x + 0.03);
    expect(near(colorOf(layers[0]), 0x8b6cff)).toBe(true);
    expect(near(colorOf(layers[1]), 0x22d3ee)).toBe(true);
    expect(near(colorOf(layers[2]), 0xf472b6)).toBe(true);
    const c = at("engram_card", 1.3);
    const front = new THREE.Vector3();
    fx(c, "fx.card.layer")[0].getWorldPosition(front);
    expect(palmWorld(c.af, "R").distanceTo(front)).toBeLessThan(0.25);
  });

  it("engram_contact whispers to a visible stone held up to the mouth, then the stone sinks into the table", () => {
    const a = at("engram_contact", 0.1);
    const stone = lit(a, "fx.stone");
    expect(stone.length).toBe(1);
    expect(glow(fx(a, "fx.stone.rim")[0])).toBeGreaterThan(1);
    const b = at("engram_contact", 1.4);
    const held = shown(b, "obsidian_stone");
    expect(held.length).toBe(1);
    expect(held[0].position.distanceTo(palmWorld(b.af, "R"))).toBeLessThan(0.1);
    expect(held[0].position.distanceTo(joint(b, "head"))).toBeLessThan(0.35);
    expect(lit(b, "fx.whisper").length).toBeGreaterThan(0);
    expect(lit(b, "fx.stone").length).toBe(0);
    const c = at("engram_contact", 2.85);
    expect(fx(c, "fx.stone")[0].position.y).toBeLessThan(TABLE.top - 0.03);
  });

  it("engram_save carries the hologram in the palm into the empty edge slot and the slot lights", () => {
    const a = at("engram_save", 1.4);
    const fig = lit(a, "fx.figure")[0];
    expect(fig).toBeTruthy();
    const b = at("engram_save", 2.4);
    const slots = fx(b, "fx.slot");
    expect(near(colorOf(slots[0]), 0x22d3ee)).toBe(true);
    expect(glow(slots[0])).toBeGreaterThan(1.5);
    expect(near(colorOf(slots[3]), 0xc4b5fd)).toBe(true);
    expect(glow(slots[3])).toBeLessThan(glow(slots[0]) / 3);
  });

  it("engram_list lights the edge slots in sequence, reachable ones bright and the others dim, with the head on the slots", () => {
    const early = at("engram_list", 0.6);
    const es = fx(early, "fx.slot");
    expect(glow(es[0])).toBeGreaterThan(glow(es[5]) + 0.5);
    const b = at("engram_list", 2.0);
    const s = fx(b, "fx.slot");
    for (const k of [0, 2, 3, 5, 6]) expect(near(colorOf(s[k]), 0x22d3ee)).toBe(true);
    for (const k of [1, 4, 7]) expect(glow(s[k])).toBeLessThan(0.6);
    for (const k of [0, 2, 3, 5, 6]) expect(glow(s[k])).toBeGreaterThan(1.5);
    for (const k of [0.4, 1.0, 1.6, 2.2]) {
      const j = at("engram_list", k).af.pose.joints;
      expect(Math.abs(j.neck[1] + j.head[1])).toBeLessThan((45 * Math.PI) / 180);
    }
  });

  it("engram_delete lifts the hologram from its slot, opens the palm and it floats away", () => {
    const a = at("engram_delete", 0.2);
    const [sx, sz] = slotAt(0);
    const f0 = lit(a, "fx.figure")[0];
    expect(Math.hypot(f0.position.x - sx, f0.position.z - sz)).toBeLessThan(0.05);
    const b = at("engram_delete", 1.1);
    expect(lit(b, "fx.figure")[0].position.y).toBeGreaterThan(TABLE.top + 0.2);
    const c = at("engram_delete", 1.9);
    const f2 = fx(c, "fx.figure").find((f) => f.visible)!;
    expect(f2.position.y).toBeGreaterThan(TABLE.top + 0.45);
    expect(visible(f2, 0.6)).toBe(false);
  });

  it("engram_block closes the fist, the hologram turns into a black stone with a visible rim, and the stone cracks open", () => {
    const a = at("engram_block", 0.1);
    expect(lit(a, "fx.figure").length).toBe(1);
    const b = at("engram_block", 1.7);
    expect(lit(b, "fx.figure").length).toBe(0);
    expect(lit(b, "fx.stone").length).toBe(1);
    expect(near(colorOf(fx(b, "fx.stone.rim")[0]), 0xff5f7e)).toBe(true);
    const c = at("engram_block", 2.85);
    const halves = fx(c, "fx.stone.half");
    expect(halves[1].position.x - halves[0].position.x).toBeGreaterThan(0.03);
    const d = at("engram_block", move("engram_block").loop - 0.02);
    expect(visible(fx(d, "fx.figure").find((f) => f.visible) ?? null, 0.6)).toBe(true);
  });

  it("engram_offer_make pushes the black plate with lit price and duration across the table", () => {
    const a = at("engram_offer_make", 0.3);
    const p0 = lit(a, "fx.plate")[0];
    expect(p0.position.z).toBeGreaterThan(0.4);
    const b = at("engram_offer_make", 1.9);
    expect(lit(b, "fx.plate")[0].position.z).toBeLessThan(-0.2);
  });

  it("engram_offer_deliver pushes the lit package and lit coins slide back across the table", () => {
    const a = at("engram_offer_deliver", 0.6);
    expect(lit(a, "fx.package").length).toBe(1);
    const zb = lit(at("engram_offer_deliver", 1.8), "fx.coin").map((o) => o.position.z);
    const zc = lit(at("engram_offer_deliver", 2.3), "fx.coin").map((o) => o.position.z);
    expect(zc.length).toBe(3);
    expect(Math.min(...zc)).toBeGreaterThan(Math.min(...zb));
  });

  it("engram_offer_accept presses the plate, the seal lights and the fee locks into a table compartment", () => {
    const a = at("engram_offer_accept", 1.1);
    expect(visible(fx(a, "fx.plate.seal")[0])).toBe(true);
    const b = at("engram_offer_accept", 2.4);
    expect(glow(fx(b, "fx.slot")[1])).toBeGreaterThan(1.5);
  });

  it("engram_offer_decline turns the plate face down and it sinks into the table", () => {
    const a = at("engram_offer_decline", 1.3);
    expect(Math.abs(fx(a, "fx.plate")[0].rotation.x)).toBeGreaterThan(2.8);
    const b = at("engram_offer_decline", 2.1);
    expect(fx(b, "fx.plate")[0].position.y).toBeLessThan(TABLE.top - 0.01);
  });

  it("ask_user types and sends, the question mark lights above the head and holds while waiting", () => {
    const a = at("ask_user", 0.6);
    expect(shown(a, "phone_case").length).toBe(1);
    expect(marked(a, "question")).toBe(false);
    expect(marked(at("ask_user", 2.2), "question")).toBe(true);
    expect(marked(at("ask_user", 0.05, 1), "question")).toBe(true);
    expect(marked(at("ask_user", 2.85, 1), "question")).toBe(true);
  });

  it("stay_silent looks at the phone, pauses with it lowered and puts it back in the pocket", () => {
    const a = at("stay_silent", 1.0);
    const b = at("stay_silent", 1.6);
    const pa = shown(a, "phone_case")[0];
    const pb = shown(b, "phone_case")[0];
    expect(pa && pb).toBeTruthy();
    expect(pb.position.y).toBeLessThan(pa.position.y - 0.02);
    expect(shown(at("stay_silent", 2.4), "phone_case", 0.01).length).toBe(0);
  });

  it("reach_out stops, the bulb lights above the head, the phone comes out and the thumbs type fast", () => {
    const a = at("reach_out", 0.3);
    expect(marked(a, "idea")).toBe(true);
    expect(shown(a, "phone_case").length).toBe(0);
    const b = at("reach_out", 1.8);
    expect(shown(b, "phone_case").length).toBe(1);
    const ys = [1.8, 1.845, 1.89, 1.935].map((k) => palmWorld(at("reach_out", k).af, "R").y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.008);
  });

  it("reach_out_list stacks old message bubbles beside the phone, clear of the face", () => {
    const s = at("reach_out_list", 2.2);
    const bubbles = [...shown(s, "msg_balloon"), ...shown(s, "msg_balloon_mine")];
    expect(bubbles.length).toBeGreaterThanOrEqual(3);
    const ys = bubbles.map((b) => b.position.y).sort((x, y) => y - x);
    expect(ys[0] - ys[ys.length - 1]).toBeGreaterThan(0.15);
    const head = joint(s, "head");
    for (const b of bubbles) expect(Math.abs(side(s, b.position)) > 0.12 || b.position.y < head.y - 0.1).toBe(true);
  });

  it("proactive_update opens a round clock and the finger sets the time range on it", () => {
    const a = at("proactive_update", 1.0);
    const clock = shown(a, "phone_clock")[0];
    expect(clock).toBeTruthy();
    const ticksA = shown(a, "clock_tick").length;
    const b = at("proactive_update", 2.4);
    expect(shown(b, "clock_tick").length).toBeGreaterThan(ticksA + 3);
    expect(palmWorld(b.af, "R").distanceTo(shown(b, "phone_clock")[0].position)).toBeLessThan(0.2);
  });

  it("agent_wait flies the green report capsule in, it spins and opens above the head", () => {
    const a = at("agent_wait", 0.8);
    expect(shown(a, "capsule_green").length).toBe(1);
    const b = at("agent_wait", 2.15);
    const caps = shown(b, "capsule_cap_green");
    expect(caps.length).toBe(2);
    const head = joint(b, "head");
    for (const c of caps) expect(c.position.y).toBeGreaterThan(head.y + 0.2);
    const card = shown(at("agent_wait", 3.0), "report_card")[0];
    expect(card).toBeTruthy();
  });

  it("agent_stop glows a red orb above the head that fades away", () => {
    expect(marked(at("agent_stop", 1.0), "orb_red")).toBe(true);
    expect(marked(at("agent_stop", 2.6), "orb_red")).toBe(false);
  });

  it("parent_message forms a small green capsule in the palm, sends it and waves", () => {
    const a = at("parent_message", 0.7);
    const cap = shown(a, "capsule_green")[0];
    expect(cap.position.distanceTo(palmWorld(a.af, "R"))).toBeLessThan(0.15);
    const b = at("parent_message", 1.5);
    const away = shown(b, "capsule_green", 0.1)[0];
    expect(away.position.distanceTo(palmWorld(b.af, "R"))).toBeGreaterThan(0.3);
    expect(palmWorld(at("parent_message", 1.8).af, "L").y).toBeGreaterThan(joint(b, "head").y - 0.25);
  });

  it("agent_message sends the message off in a blue capsule", () => {
    const a = at("agent_message", 0.7);
    expect(shown(a, "capsule_blue").length).toBe(1);
    const b = at("agent_message", 1.4);
    const cap = shown(b, "capsule_blue", 0.1)[0];
    expect(cap.position.distanceTo(palmWorld(b.af, "R"))).toBeGreaterThan(0.3);
  });

  it("agent_list opens a hologram screen in front at chest level to the side of the face and robots appear as a list", () => {
    const s = at("agent_list", 1.6);
    const panel = shown(s, "holo_panel")[0];
    expect(panel).toBeTruthy();
    expect(shown(s, "holo_row").length).toBe(4);
    const head = joint(s, "head");
    expect(Math.abs(side(s, panel.position))).toBeGreaterThan(0.15);
    expect(panel.position.y).toBeLessThan(head.y);
    expect(shown(at("agent_list", 0.1), "holo_row").length).toBeLessThan(2);
  });

  it("agent_status splits the hologram screen into tiles, each playing a live robot view", () => {
    const a = at("agent_status", 0.05);
    expect(shown(a, "holo_view").length).toBe(0);
    expect(shown(a, "holo_panel").length).toBe(1);
    const b = at("agent_status", 1.2);
    const c = at("agent_status", 1.6);
    expect(shown(b, "holo_view").length).toBe(6);
    const db = shown(b, "holo_dot", 0.3).map((d) => d.position);
    const dc = shown(c, "holo_dot", 0.3).map((d) => d.position);
    expect(db.length).toBe(6);
    expect(db.some((p, i) => p.distanceTo(dc[i]) > 0.01)).toBe(true);
    expect(Math.abs(side(b, shown(b, "holo_view")[0].position))).toBeGreaterThan(0.05);
  });
});
