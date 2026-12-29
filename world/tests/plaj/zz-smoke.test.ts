import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { runFor, sweep } from "../anim/harness";

const IDS = ["plaj_eat.sandwich", "plaj_eat.greek_salad", "plaj_drink.cola", "plaj_drink.smoothie", "plaj_snack.potato_chips", "plaj_snack.chocolate_bar", "plaj_snack.yogurt", "plaj_ice_cream"];

describe("smoke", () => {
  for (const id of IDS)
    it(id, () => {
      const m = move(id)!;
      const r = sweep(m, runFor(m, "plaj_lounger_1"));
      const hits = [...new Set(r.hits.map((h) => `${h.body}/${h.part}@${h.t.toFixed(1)}`))];
      console.log(id, "enter", m.enter.toFixed(1), "exit", m.exit.toFixed(1), "\nhits", hits.slice(0, 12).join(" "), "\njumps", r.jumps.slice(0, 10).map((j) => `${j.joint}@${j.t.toFixed(2)}:${j.d.toFixed(3)}`).join(" "), "\nreach", r.reach.slice(0, 8).map((j) => `${j.side}@${j.t.toFixed(2)}:${j.e.toFixed(3)}`).join(" "), "\nlimits", r.limits.slice(0, 6).map((l) => `${l.what}@${l.t.toFixed(1)}`).join(" | "));
      expect(true).toBe(true);
    });
});
