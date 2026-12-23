import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GLASS, SHOWER, TOILET, bandAt, showerFrost, toiletFrost } from "../src/anim/kits/private/bath";
import type { FxState } from "../src/anim/kits/types";
import { animScript } from "../src/anim/scripts";
import { emptyFx } from "../src/fx/live";
import { SHOWER_H, SHOWER_HEAD, WC_GLASS } from "../src/items/private/bath";
import { BRAND, GEM } from "../src/scene/theme";
import { VEIL, buildWorld } from "../src/world";

const st = (move: string, phase: FxState["phase"], t: number, extra: Partial<FxState> = {}): FxState => ({ ...emptyFx(1), move, phase, t, actor: null, ...extra });

describe("shower and toilet privacy glass", () => {
  it("frosts the shower only while someone is inside with the door shut", () => {
    expect(showerFrost(emptyFx())).toBe(0);
    expect(showerFrost(st("shower", "enter", 0))).toBe(0);
    expect(showerFrost(st("shower", "enter", SHOWER.enter * 0.3))).toBe(0);
    expect(showerFrost(st("shower", "enter", SHOWER.enter * 0.99))).toBeCloseTo(1, 3);
    for (let t = 0; t < SHOWER.loop; t += 0.25) expect(showerFrost(st("shower", "loop", t))).toBe(1);
    expect(showerFrost(st("shower", "exit", SHOWER.exit * 0.98))).toBe(0);
    expect(showerFrost(st("shower", "exit", SHOWER.exit * 0.05))).toBeGreaterThan(0.9);
    expect(GLASS.frosted).toBeGreaterThanOrEqual(0.84);
  });

  it("frosts the toilet while occupied and keeps it frosted at rest", () => {
    expect(toiletFrost(emptyFx())).toBe(0);
    for (let t = 0; t < TOILET.loop; t += 0.25) expect(toiletFrost(st("toilet", "loop", t))).toBe(1);
    expect(toiletFrost(st("toilet", "exit", TOILET.exit * 0.99))).toBe(0);
    expect(WC_GLASS.rest).toBeGreaterThanOrEqual(0.8);
    expect(WC_GLASS.door).toBeGreaterThanOrEqual(WC_GLASS.rest);
  });

  it("sweeps a cyan light band from head to toe in 1.5 s", () => {
    expect(GLASS.band).toBe(BRAND.cyan);
    expect(GLASS.sweep).toBe(1.5);
    const top = bandAt(0.02);
    const mid = bandAt(0.75);
    const low = bandAt(1.45);
    expect(top.y).toBeGreaterThan(1.8);
    expect(mid.y).toBeLessThan(top.y);
    expect(low.y).toBeLessThan(0.3);
    expect(mid.k).toBeGreaterThan(0.9);
  });

  it("hangs the shower head behind and well above the bather's head", () => {
    expect(SHOWER_H - SHOWER_HEAD.drop).toBeGreaterThan(2.2);
    expect(SHOWER_HEAD.back).toBeGreaterThan(0.1);
  });

  for (const id of ["shower", "toilet"]) {
    it(`turns the ${id} occupant into one flat silhouette behind ~85% frost`, () => {
      const loop = id === "shower" ? SHOWER.loop : TOILET.loop;
      const script = animScript({ id, body: "female", stop: 4 + loop * 2 });
      const world = buildWorld(null);
      const actor = script.cast[0].actor;
      world.add("agent", actor);
      const mid = 4 + loop * 0.5;
      world.update(mid);
      const live = [...world.lives.values()][0];
      expect(live.veil).toBe(1);
      const rig = world.bodies.get("agent")!.rig;
      const flat = new THREE.Color(VEIL.color);
      for (const m of rig.materials) {
        expect(m.emissive.getHex()).toBe(flat.getHex());
        expect(Math.max(m.color.r, m.color.g, m.color.b)).toBeLessThan(0.2);
      }
      let frosted = 0;
      live.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !/^(shower\.glass|shower\.roof|wc\.wall|wc\.door)$/.test(mesh.name) || !mesh.visible) return;
        expect((mesh.material as THREE.Material).opacity, mesh.name).toBeGreaterThanOrEqual(0.84);
        frosted++;
      });
      expect(frosted).toBeGreaterThan(3);
      world.update(script.length + 2);
      for (const m of rig.materials) expect(m.emissive.getHex()).not.toBe(flat.getHex());
      expect(VEIL.color).toBe(GEM.night);
    });
  }

  it("lights a #ff5f7e DOLU lamp only while the toilet is occupied", () => {
    const script = animScript({ id: "toilet", body: "male" });
    const world = buildWorld(null);
    world.add("agent", script.cast[0].actor);
    world.update(4 + TOILET.loop * 0.5);
    const live = [...world.lives.values()][0];
    const lamps: THREE.Object3D[] = [];
    live.root.traverse((o) => o.name === "fx.wc.lamp" && lamps.push(o));
    expect(lamps.length).toBeGreaterThanOrEqual(1);
    for (const l of lamps) {
      expect(l.visible).toBe(true);
      const face = l.children[0] as THREE.Mesh;
      expect(`#${(face.material as THREE.MeshBasicMaterial).color.getHexString()}`).toBe(BRAND.destructive);
    }
    live.update(emptyFx(9));
    for (const l of lamps) expect(l.visible).toBe(false);
  });
});
