import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FAMILIES, MEALS, SERVED, UTENSILS, mealMove, mealOfMove } from "../src/items/meals";
import { KNIFE, familyOf, hasLook, lookOf, mealKind } from "../src/fx/props/meals";
import { buildProp, hasProp } from "../src/fx/props";
import { hasMove, move } from "../src/anim/kits";
import { pieceGrip } from "../src/anim/kits/salon/meals";
import { synthUser } from "../src/anim/kits/salon/synth";
import { activityName } from "../src/names";

function meshes(kind: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  buildProp(kind).traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

describe("meals", () => {
  it("serves every dish of the menu but ice cream at the synthesizer, each with its own look, move and props", () => {
    expect(MEALS).toHaveLength(124);
    expect(MEALS.filter((m) => m.routed).map((m) => m.id)).toEqual(["ice_cream"]);
    expect(SERVED).toHaveLength(123);
    const eat = move("eat");
    for (const m of SERVED) {
      expect(hasLook(m.id), m.id).toBe(true);
      const mv = move(mealMove(m));
      expect([mv.enter, mv.loop, mv.exit, mv.item, mv.stops], m.id).toEqual([eat.enter, eat.loop, eat.exit, eat.item, eat.stops]);
      expect(mealOfMove(mv.id), m.id).toBe(m);
      expect(hasProp(mealKind(m, "dish")), m.id).toBe(true);
      if (m.utensil === "hands") {
        expect(hasProp(mealKind(m, "piece")) && hasProp(mealKind(m, "rest")), m.id).toBe(true);
        expect(lookOf(m.id).piece, m.id).toBeTruthy();
      } else {
        expect(hasProp(mealKind(m, "tool")), m.id).toBe(true);
        expect(lookOf(m.id).piece, m.id).toBeUndefined();
      }
      expect(FAMILIES).toContain(familyOf(lookOf(m.id).vessel));
      expect(synthUser({ move: mv.id, phase: "enter" }), m.id).not.toBeNull();
    }
    expect(hasMove("eat.ice_cream")).toBe(false);
    expect(hasProp(KNIFE)).toBe(true);
  });

  it("uses every family and every utensil", () => {
    for (const f of FAMILIES) expect(SERVED.some((m) => familyOf(lookOf(m.id).vessel) === f), f).toBe(true);
    for (const u of UTENSILS) expect(SERVED.some((m) => m.utensil === u), u).toBe(true);
  });

  it("gives every dish a model of its own", () => {
    const seen = new Map<string, string>();
    for (const m of SERVED) {
      const sig = meshes(mealKind(m, "dish"))
        .map((x) => `${x.geometry.name || x.geometry.type}:${(x.material as THREE.MeshStandardMaterial).color.getHexString()}:${x.position.toArray().map((v) => v.toFixed(3))}`)
        .sort()
        .join("|");
      expect(seen.get(sig), m.id).toBeUndefined();
      seen.set(sig, m.id);
    }
  });

  it("keeps each dish on its vessel and inside the space of a place setting", () => {
    for (const m of SERVED) {
      const box = new THREE.Box3().setFromObject(buildProp(mealKind(m, "dish")));
      const size = box.getSize(new THREE.Vector3());
      expect(size.x, m.id).toBeLessThan(0.34);
      expect(size.z, m.id).toBeLessThan(0.26);
      expect(size.y, m.id).toBeLessThan(0.17);
      expect(box.min.y, m.id).toBeGreaterThanOrEqual(-1e-3);
    }
  });

  it("brings the front of each hand-held piece to the mouth, held at its origin", () => {
    for (const m of SERVED.filter((x) => x.utensil === "hands")) {
      const tips = meshes(mealKind(m, "piece")).filter((x) => x.name === "prop.tip");
      expect(tips, m.id).toHaveLength(1);
      const g = pieceGrip(m);
      const box = new THREE.Box3().setFromObject(buildProp(mealKind(m, "piece")));
      expect(g.tip[2], m.id).toBeLessThanOrEqual(box.min.z + 0.012);
      expect(Math.hypot(...g.tip), m.id).toBeLessThan(0.16);
    }
  });

  it("names the meal in the activity log by its dish", () => {
    expect(activityName("eat", "ramen")).toEqual({ tr: "Yemek · Ramen", en: "Meal · Ramen" });
    expect(activityName("eat", "english_breakfast")).toEqual({ tr: "Yemek · İngiliz kahvaltısı", en: "Meal · Full English breakfast" });
  });
});
