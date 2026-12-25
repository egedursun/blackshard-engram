import * as THREE from "three";
import { describe, expect, it } from "vitest";
import animations from "../../assets/animations.json";
import type { ItemFx } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { KITS } from "../../src/anim/kits/salon";
import { TVK, remoteShown } from "../../src/anim/kits/salon/tv";
import { rootMatrix } from "../../src/anim/frame";
import { cutSeconds } from "../../src/anim/play";
import { copiesOf } from "../../src/anim/spots";
import { palmWorld } from "../../src/fx/held";
import { TvDirector, tvPhase } from "../../src/fx/tv-show";
import { house } from "../../src/house";
import { SOFA_SEAT } from "../../src/items/salon";
import { TV_KIND, TV_TIMES, remoteSpot } from "../../src/items/tv";
import type { TvView } from "../../src/protocol/TvView";
import { holding, loopAt, part, snap, visible, type Snap } from "./beat";

function joint(s: Snap, name: string): THREE.Vector3 {
  const m = (s.af.skeleton as unknown as Record<string, THREE.Matrix4>)[name];
  return new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(rootMatrix(s.af.x, s.af.y, s.af.heading, s.af.rootY));
}

function remote(): THREE.Vector3 {
  const r = remoteSpot();
  return new THREE.Vector3(r.x, r.y, r.z);
}

const VIEW: TvView = { channel: "belgesel", program: "okyanus_derinlikleri", lines: { tr: ["bir"], en: ["one"] } };

function fx(phase: ItemFx["phase"], t: number, o: Partial<ItemFx> = {}): ItemFx {
  return { id: "tv_1", move: TV_KIND, phase, t, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false, tv: VIEW, ...o };
}

describe("the tv pastime move", () => {
  it("is the salon television's move, holds the remote and keeps the timing of assets/animations.json", () => {
    const m = move("tv");
    expect(KITS.find((k) => k.kind === TV_KIND)?.moves).toContain(m);
    expect(m.item).toBe(TV_KIND);
    expect(m.held).toBe("remote");
    const a = animations.animations.find((x) => x.id === "tv")!;
    expect([a.enter, a.loop, a.exit]).toEqual([m.enter, m.loop, m.exit]);
    expect([m.enter, m.loop, m.exit]).toEqual([TV_TIMES.enter, TV_TIMES.loop, TV_TIMES.exit]);
    expect(TVK.presses).toEqual([TV_TIMES.on, TV_TIMES.zap]);
    expect(TVK.pick.end).toBeLessThan(TVK.sit[0] + 1e-9);
    expect(TVK.sit[1]).toBeLessThan(TV_TIMES.on);
  });

  it("picks the remote up from the coffee table with the right hand", () => {
    const before = snap("tv", TVK.pick.grab * 0.5);
    expect(visible(part(before, "tv.remote"))).toBe(true);
    const grab = snap("tv", TVK.pick.grab - 0.02);
    expect(palmWorld(grab.af, "R").distanceTo(remote())).toBeLessThan(0.08);
    expect(visible(part(snap("tv", TVK.pick.grab + 0.05), "tv.remote"))).toBe(true);
    const lifted = snap("tv", TVK.pick.end - 0.05);
    expect(holding(lifted, "remote", "R")).toBe(true);
    expect(visible(part(lifted, "tv.remote"))).toBe(false);
  });

  it("sits on the sofa seat facing the screen and rests the remote in the lap", () => {
    const s = snap("tv", loopAt("tv", 0.5));
    const sofa = copiesOf("sofa")[0];
    expect(s.af.x).toBeGreaterThan(sofa.box[0]);
    expect(s.af.x).toBeLessThan(sofa.box[2]);
    expect(s.af.y).toBeGreaterThan(sofa.box[1]);
    expect(s.af.y).toBeLessThan(sofa.box[3]);
    const hips = joint(s, "hips");
    expect(hips.y).toBeGreaterThan(SOFA_SEAT);
    expect(hips.y).toBeLessThan(SOFA_SEAT + 0.25);
    expect(holding(s, "remote", "R")).toBe(true);
    const tv = house.items.find((i) => i.item === TV_KIND)!;
    const toScreen = Math.atan2(tv.pose_look[0] - s.af.x, tv.pose_look[1] - s.af.y);
    expect(Math.abs(Math.atan2(Math.sin(s.af.heading - toScreen), Math.cos(s.af.heading - toScreen)))).toBeLessThan(0.15);
    const palm = palmWorld(s.af, "R");
    expect(palm.y).toBeLessThan(hips.y + 0.35);
  });

  it("points the remote at the screen when it presses, higher and further out than the lap", () => {
    const lap = snap("tv", loopAt("tv", 0.5));
    const aim = snap("tv", TV_TIMES.on);
    const lapPalm = palmWorld(lap.af, "R");
    const aimPalm = palmWorld(aim.af, "R");
    expect(aimPalm.y - lapPalm.y).toBeGreaterThan(0.15);
    const tv = house.items.find((i) => i.item === TV_KIND)!;
    const toward = (p: THREE.Vector3) => -(p.x - tv.pose[0]);
    expect(toward(aimPalm)).toBeGreaterThan(toward(lapPalm) + 0.1);
    expect(holding(aim, "remote", "R")).toBe(true);
  });

  it("puts the remote back on the table when it gets up, and a cut remote ends there too", () => {
    const m = move("tv");
    const end = m.enter + m.loop;
    const after = snap("tv", end + m.exit + 0.1, { stop: end });
    expect(visible(part(after, "tv.remote"))).toBe(true);
    expect(holding(after, "remote")).toBe(false);
    const placing = snap("tv", end + TVK.put.release - 0.02, { stop: end });
    expect(palmWorld(placing.af, "R").distanceTo(remote())).toBeLessThan(0.1);
    const stop = loopAt("tv", 0.4);
    const cut = snap("tv", stop + cutSeconds(m) + 0.05, { stop, cut: true });
    expect(visible(part(cut, "tv.remote"))).toBe(true);
    expect(holding(cut, "remote")).toBe(false);
  });

  it("shows the table remote only while it is not in the hand", () => {
    const st = (phase: ItemFx["phase"], t: number, o: Partial<ItemFx> = {}) => remoteShown(fx(phase, t, o));
    expect(st("idle", 0, { move: null })).toBe(1);
    expect(st("enter", 0.1)).toBe(1);
    expect(st("enter", TVK.pick.grab + 0.2)).toBe(0);
    expect(st("loop", 1)).toBe(0);
    expect(st("exit", 1)).toBe(0);
    expect(st("exit", TVK.put.release + 0.2)).toBe(1);
    expect(st("exit", 0.2, { cut: true, stopped: { phase: "enter", t: 0.1 } })).toBe(1);
  });
});

describe("the screen while the tv pastime plays", () => {
  it("stays off until the first press, zaps to another channel, then settles on the chosen one and goes off at the end", () => {
    expect(tvPhase("enter", TV_TIMES.on - 0.01, false)).toBe("off");
    expect(tvPhase("enter", TV_TIMES.on + 0.01, false)).toBe("zap");
    expect(tvPhase("enter", TV_TIMES.zap + 0.01, false)).toBe("on");
    expect(tvPhase("loop", 0, false)).toBe("on");
    expect(tvPhase("exit", TV_TIMES.off - 0.01, false)).toBe("on");
    expect(tvPhase("exit", TV_TIMES.off + 0.01, false)).toBe("off");
    expect(tvPhase("exit", 0, true)).toBe("off");
    expect(tvPhase("idle", 0, false)).toBe("off");
  });

  it("shows what the server chose, in the screen language, timed from the press", () => {
    const d = new TvDirector();
    expect(d.show([fx("enter", 1)], 100, "tr", null)).toBeNull();
    const zap = d.show([fx("enter", TV_TIMES.on + 0.5)], 100, "tr", null)!;
    expect(zap).toMatchObject({ channel: "belgesel", program: "okyanus_derinlikleri", zap: true });
    expect(100 - zap.since).toBeCloseTo(0.5, 5);
    const on = d.show([fx("enter", TV_TIMES.zap + 0.25)], 101, "en", null)!;
    expect(on).toMatchObject({ zap: false, lines: ["one"], lang: "en" });
    expect(101 - on.since).toBeCloseTo(0.25, 5);
    const loop = d.show([fx("loop", 2, { cycle: 1 })], 110, "tr", null)!;
    expect(110 - loop.since).toBeCloseTo(TV_TIMES.enter - TV_TIMES.zap + TV_TIMES.loop + 2, 5);
    expect(loop.lines).toEqual(["bir"]);
    expect(d.show([fx("exit", 1)], 120, "tr", null)).toBeNull();
    expect(d.show([], 121, "tr", null)).toBeNull();
  });

  it("uses the demo channel when no server show came with the move", () => {
    const d = new TvDirector();
    const demo: TvView = { channel: "spor", program: "", lines: { tr: [], en: [] } };
    expect(d.show([fx("loop", 1, { tv: null })], 10, "tr", demo)).toMatchObject({ channel: "spor", program: "" });
    expect(d.show([fx("loop", 1, { tv: null })], 10, "tr", null)).toBeNull();
  });
});
