import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { hasMove, move } from "../../src/anim/kits";
import { SNACK } from "../../src/anim/kits/salon/fridge";
import { FRUIT } from "../../src/anim/kits/salon/seating";
import { SNACKING, contactKind, snackMove } from "../../src/anim/kits/salon/snacks";
import { buildProp, hasProp } from "../../src/fx/props";
import { PANTRY } from "../../src/items/pantry";
import { SNACKS, coverOf, kindOf, moveId, snackOf, type Snack } from "../../src/items/snacks";
import { holding, loopAt, part, snap } from "./beat";

function colours(o: THREE.Object3D): Set<string> {
  const out = new Set<string>();
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if ((c as THREE.Mesh).isMesh && m?.color) out.add(`#${m.color.getHexString()}`);
  });
  return out;
}

function shape(o: THREE.Object3D): string {
  const parts: string[] = [];
  o.traverse((c) => {
    const g = (c as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if ((c as THREE.Mesh).isMesh && g) parts.push(`${g.type}:${g.getAttribute("position").count}`);
  });
  return parts.sort().join(",");
}

function prepStart(s: Snack): number {
  return s.item === "kitchen_island" ? FRUIT.enter : SNACK.enter;
}

describe("snacks and fruit: one move, one model and one way of eating for every item", () => {
  it("gives every item of the catalogue its move on the item it comes from, with the props it needs", () => {
    for (const s of SNACKS) {
      expect(hasMove(moveId(s)), s.id).toBe(true);
      const m = move(moveId(s));
      expect(m.item, s.id).toBe(s.item);
      expect(m.held, s.id).toBe(kindOf(s));
      expect(hasProp(kindOf(s)), s.id).toBe(true);
      expect(hasProp(contactKind(s)), s.id).toBe(true);
      if (coverOf(s)) expect(hasProp(kindOf(s, "cover")), s.id).toBe(true);
      expect(m.loop, s.id).toBe(SNACKING.loop[s.eat]);
    }
    expect(snackOf("potato_chips")?.item).toBe("pantry");
    expect(snackOf("yogurt")?.item).toBe("fridge");
    expect(snackOf("banana")?.item).toBe("kitchen_island");
  });

  it("builds every item from its family with its own colour, and no two items look the same", () => {
    const seen = new Map<string, string>();
    for (const s of SNACKS) {
      const main = buildProp(kindOf(s));
      const piece = s.eat === "pick" ? buildProp(kindOf(s, "piece")) : main;
      const tones = new Set([...colours(main), ...colours(piece)]);
      expect(tones.has(s.colour.toLowerCase()) || tones.has(s.accent.toLowerCase()), s.id).toBe(true);
      const look = `${shape(main)}|${[...colours(main)].sort().join(",")}`;
      expect(seen.get(look), `${s.id} looks like ${seen.get(look)}`).toBeUndefined();
      seen.set(look, s.id);
    }
  });

  it("opens the pantry door to take a dry snack and closes it again before eating", () => {
    const id = "snack.potato_chips";
    const door = (t: number) => part(snap(id, t), "pantry.door")!.position.x;
    const shut = door(0.1);
    expect(door((SNACK.t.open[1] + SNACK.t.close[0]) / 2) - shut).toBeCloseTo(-PANTRY.fit.travel, 3);
    expect(door(SNACK.enter + 0.2)).toBeCloseTo(shut, 3);
    expect(holding(snap(id, SNACK.t.lift[1]), kindOf(snackOf("potato_chips")!), undefined)).toBe(true);
  });

  it("tears the bag, lifts the lid, unwraps the bar and peels the fruit before the first bite, then leaves the cover behind", () => {
    for (const id of ["potato_chips", "turkish_delight", "chocolate_bar", "banana", "orange", "yogurt"]) {
      const s = snackOf(id)!;
      const m = moveId(s);
      const before = snap(m, prepStart(s) + 0.05);
      expect(snackMove(s).enter, id).toBeGreaterThan(prepStart(s));
      expect(before.held.shown().some((h) => h.kind === kindOf(s, "cover") && h.opacity > 0.5), `${id} starts closed`).toBe(true);
      const eating = snap(m, loopAt(m, 0.1));
      expect(eating.held.shown().some((h) => h.kind === kindOf(s, "cover")), `${id} cover is gone`).toBe(false);
      expect(holding(eating, kindOf(s)), `${id} is held`).toBe(true);
    }
  });

  it("brings a piece, a spoon or the item itself to the mouth according to how it is eaten", () => {
    for (const id of ["almonds", "pudding", "apple", "kiwi", "grapes", "watermelon"]) {
      const s = snackOf(id)!;
      const m = moveId(s);
      const b = SNACKING.bite[s.eat];
      const at = snap(m, loopAt(m, ((b[0] + b[1]) / 2) / SNACKING.loop[s.eat]));
      expect(holding(at, contactKind(s), "R", 0.1), id).toBe(true);
      if (s.eat !== "bite") expect(holding(at, kindOf(s), "L", 0.1), `${id} container in the left hand`).toBe(true);
    }
  });
});
