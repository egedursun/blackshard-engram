import { describe, expect, it } from "vitest";
import { installKamp } from "./fixture";

installKamp();

const { Actor } = await import("../../src/anim/actor");
const { coolerShown } = await import("../../src/anim/kits/kamp/drink");
const { animations } = await import("../../src/anim/animations");
const { spot } = await import("../../src/anim/spots");

// A camp drink is played at a chair but made at the cooler: the screen hands the cooler the same play (as the actor's
// items, the way world.ts drives every live item), so its lid opens and its stock leaves the ice as the hand takes it.
describe("the stops of a camp trip see the play", () => {
  it("gives the cooler the drink's play while it is made, with the body that makes it", () => {
    const chair = spot("kamp_chair_1");
    const move = "kamp_drink.cola";
    const actor = new Actor({ start: { x: chair.stand.x, y: chair.stand.y, heading: 0 } });
    actor.push({ type: "animation_start", start: 0, animation: move, item: chair.id });
    const enter = animations.find((a) => a.id === move)!.enter!;
    let opened = 0;
    let taken = false;
    for (let t = 0.2; t < enter; t += 0.25) {
      const af = actor.at(t);
      const cooler = af.items.find((i) => i.id.startsWith("kamp_cooler"));
      expect(cooler, `t=${t}`).toBeDefined();
      expect(cooler!.move).toBe(move);
      expect(cooler!.lit).toBe(0);
      const shown = coolerShown(cooler!);
      if (shown) {
        opened = Math.max(opened, shown.lid);
        if (shown.slot < 0.01) taken = true;
      }
    }
    expect(opened).toBeGreaterThan(1);
    expect(taken).toBe(true);
  });
});
