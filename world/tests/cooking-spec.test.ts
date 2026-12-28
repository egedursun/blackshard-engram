import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { COOKING, dishesOf, moveFor } from "../src/cooking/menu";
import { PIECES } from "../src/cooking/pieces";
import { COOK_MOVES, planOf, stepTimeline } from "../src/anim/kits/cooking/moves";
import { STEPS } from "../src/anim/kits/cooking/steps";
import { MOVES } from "../src/anim/kits";
import { COOK_MOVE_IDS } from "../src/anim/ekb";
import { COOK_PROPS, EXTRA_PROP_KINDS, FOOD_PROP_KINDS, NEW_PROP_KINDS, REUSED_PROP_KINDS } from "../src/fx/props/cooking";
import { FOOD, mealKind } from "../src/fx/props/meals";
import { buildProp } from "../src/fx/props";
import { ITEM_MODELS, loadLateItems } from "../src/items/catalog";
import { MEALS } from "../src/items/meals";

type Spec = {
  menu: { dish_count_min: number; dish_count_max: number; per_method_min: number; per_method_max: number; new_dish_models_allowed: boolean };
  shared_start: string[];
  shared_end: string[];
  methods: Record<string, { steps: string[]; flip_once?: string[]; cooking?: boolean }>;
  moves: { one_short_move_per_step: boolean; shared_across_methods: string[]; per_dish_animation_allowed: boolean };
  new_props: string[];
  reused_props: string[];
  dishes: { dish_tally_increment_per_meal: number };
};

const spec = JSON.parse(readFileSync(join(__dirname, "..", "docs", "specs", "mutfak-atolyesi.json"), "utf8")) as Spec;
const ITEM_PROPS = ["studio_stove", "studio_oven", "fryer"];

beforeAll(async () => {
  await loadLateItems();
});

describe("the cooking studio follows the owner's machine-readable spec", () => {
  it("has the eight methods with exactly the spec's step sequences, the shared start and end around each, one short move per step", () => {
    expect(Object.keys(spec.methods)).toEqual(COOKING.methods.map((m) => m.id));
    for (const m of COOKING.methods) {
      expect(m.steps.map((s) => s.id), m.id).toEqual(spec.methods[m.id].steps);
      expect(m.cooking, m.id).toBe(spec.methods[m.id].cooking ?? true);
      const seq = m.sequence.map((s) => s.id);
      const start = spec.shared_start.filter((id) => m.washes || id !== "wash_at_sink_if_needed");
      expect(seq, m.id).toEqual([...start, ...spec.methods[m.id].steps, ...spec.shared_end]);
      for (const s of m.sequence) {
        expect(s.moves.length, `${m.id} ${s.id}`).toBeGreaterThan(0);
        expect(s.moves.length, `${m.id} ${s.id}`).toBeLessThanOrEqual(2);
      }
    }
    expect(spec.moves.one_short_move_per_step).toBe(true);
    for (const m of COOKING.methods) {
      const plan = planOf(m.id);
      const steps = plan.legs.filter((l) => l.kind === "step");
      const enterSteps = m.sequence.slice(0, m.sequence.findIndex((s) => s.id === "carry_to_table"));
      expect(steps.length, m.id).toBe(enterSteps.length);
      for (const l of steps) if (l.kind === "step") expect(l.dur, `${m.id} ${l.step}`).toBeLessThanOrEqual(5.5);
    }
  });

  it("shares chop, stir and flip across methods as one move each, and an alternative never changes a step's length", () => {
    expect(spec.moves.shared_across_methods).toEqual(COOKING.shared_moves);
    for (const id of spec.moves.shared_across_methods) {
      const users = COOKING.methods.filter((m) => m.steps.some((s) => s.moves.includes(id)));
      expect(users.length, id).toBeGreaterThanOrEqual(2);
      expect(STEPS[id], id).toBeDefined();
    }
    for (const m of COOKING.methods)
      for (const s of m.sequence) {
        for (const id of s.moves) if (id !== "carry" && id !== "eat" && id !== "leave_plate") expect(STEPS[id], `${m.id} ${s.id} ${id}`).toBeDefined();
        if (s.moves.length === 2) expect(STEPS[s.moves[1]].dur, `${m.id} ${s.id}`).toBe(STEPS[s.moves[0]].dur);
      }
    const flips = dishesOf("pan").filter((d) => moveFor(d, COOKING.methods[0].steps[3]) === "flip").map((d) => MEALS.find((x) => x.id === d.id)!.tr.toLocaleLowerCase("tr"));
    expect(flips).toEqual((spec.methods.pan.flip_once ?? []).map((n) => n.toLocaleLowerCase("tr")));
  });

  it("plays one move per method and none per dish, with the same timeline for every dish of a method", () => {
    expect(spec.moves.per_dish_animation_allowed).toBe(false);
    expect(COOK_MOVES.map((m) => m.id)).toEqual(COOKING.methods.map((m) => m.move));
    expect(COOK_MOVE_IDS).toEqual(COOKING.methods.map((m) => m.move));
    const cook = MOVES.filter((m) => m.id.startsWith("cook."));
    expect(cook.map((m) => m.id)).toEqual(COOKING.methods.map((m) => m.move));
    for (const d of COOKING.menu) expect(MOVES.filter((m) => m.id === `cook.${d.id}` || m.id === `eat.${d.id}.cook`).every((m) => COOKING.methods.some((x) => x.move === m.id)), d.id).toBe(true);
    for (const m of COOKING.methods) {
      const first = stepTimeline(m.id, dishesOf(m.id)[0].id).map((s) => [s.step, s.at, s.dur]);
      for (const d of dishesOf(m.id)) expect(stepTimeline(m.id, d.id).map((s) => [s.step, s.at, s.dur]), d.id).toEqual(first);
    }
  });

  it("serves about forty existing dishes, four to six per method, each plated with its existing model", () => {
    const n = COOKING.menu.length;
    expect(n).toBeGreaterThanOrEqual(spec.menu.dish_count_min);
    expect(n).toBeLessThanOrEqual(spec.menu.dish_count_max);
    for (const m of COOKING.methods) {
      const k = dishesOf(m.id).length;
      expect(k, m.id).toBeGreaterThanOrEqual(spec.menu.per_method_min);
      expect(k, m.id).toBeLessThanOrEqual(spec.menu.per_method_max);
    }
    expect(spec.menu.new_dish_models_allowed).toBe(false);
    for (const d of COOKING.menu) {
      const meal = MEALS.find((x) => x.id === d.id);
      expect(meal, d.id).toBeDefined();
      expect(() => buildProp(mealKind(meal!, "dish")), d.id).not.toThrow();
    }
  });

  it("chops every dish into small blocky pieces in two to four colours from the existing food palette", () => {
    const palette = new Set(Object.values(FOOD));
    for (const d of COOKING.menu) {
      const keys = PIECES[d.id];
      expect(keys, d.id).toBeDefined();
      expect(keys.length, d.id).toBeGreaterThanOrEqual(2);
      expect(keys.length, d.id).toBeLessThanOrEqual(4);
      for (const k of keys) expect(palette.has(FOOD[k]), `${d.id} ${k}`).toBe(true);
    }
    for (const kind of FOOD_PROP_KINDS) expect(() => buildProp(kind), kind).not.toThrow();
  });

  it("adds exactly the owner's new props and the five approved hand tools, and reuses every other prop", () => {
    expect([...Object.keys(NEW_PROP_KINDS), ...ITEM_PROPS].sort()).toEqual([...spec.new_props].sort());
    for (const kind of ITEM_PROPS) expect(ITEM_MODELS[kind], kind).toBeDefined();
    expect(Object.keys(EXTRA_PROP_KINDS)).toEqual(COOKING.approved_extras.map((e) => e.prop));
    for (const e of COOKING.approved_extras) expect(e.spec.length, e.prop).toBeGreaterThan(5);
    expect(Object.keys(REUSED_PROP_KINDS)).toEqual(spec.reused_props);
    for (const kind of [...Object.values(NEW_PROP_KINDS), ...Object.values(EXTRA_PROP_KINDS), ...Object.values(REUSED_PROP_KINDS)]) expect(() => buildProp(kind), kind).not.toThrow();
    const own = Object.keys(COOK_PROPS);
    const reusedWrappers = Object.values(REUSED_PROP_KINDS).filter((k) => k.startsWith("cook."));
    expect(own.sort()).toEqual([...Object.values(NEW_PROP_KINDS), ...Object.values(EXTRA_PROP_KINDS), ...reusedWrappers, ...FOOD_PROP_KINDS].sort());
  });

  it("counts one dish per meal through the shared dish tally", () => {
    expect(spec.dishes.dish_tally_increment_per_meal).toBe(1);
    const kinds = JSON.parse(readFileSync(join(__dirname, "..", "src", "protocol", "kinds.json"), "utf8")) as { kinds: { name: string; moves: string[] }[] };
    const eat = kinds.kinds.find((k) => k.name === "eat")!;
    for (const m of COOKING.methods) expect(eat.moves, m.move).toContain(m.move);
    expect(kinds.kinds.some((k) => k.name.startsWith("cook"))).toBe(false);
  });
});
