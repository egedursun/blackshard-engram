import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { TABLE_STATES } from "../../src/anim/kits/kafe/plan";
import { timesOfMove } from "../../src/anim/kits/kafe/times";
import { kafePlan } from "../../src/anim/kits/kafe/table";
import { spot } from "../../src/anim/spots";
import { buildWorld } from "../../src/world";
import { installKafe } from "./fixture";

installKafe();

// The screen's own world: a café table becomes a live item when the guest uses it, its chair is pulled in, and
// the table's state reaches the service robots.
describe("a café order in the screen's world", () => {
  it("makes the café table live, pulls its chair in and tells the robots", () => {
    const id = "kafe_table_6";
    const s = spot(id);
    const agent = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    agent.push({ type: "animation_start", start: 1, animation: "kafe_eat.ramen", item: id });
    const world = buildWorld(null);
    world.sync([{ name: "agent", actor: agent }]);
    const at = 1 + timesOfMove("kafe_eat.ramen").enter + 1;
    world.update(at);
    const live = world.lives.get(id);
    expect(live, "the café table is live").toBeTruthy();
    const chair = live!.extras[0].position;
    const plan = kafePlan(s);
    expect(chair.x).toBeCloseTo(plan.work.x, 6);
    expect(chair.z).toBeCloseTo(plan.work.y, 6);
    const st = TABLE_STATES.get(id)!;
    expect(st.move).toBe("kafe_eat.ramen");
    expect(st.started).toBe(1);
    expect(move("kafe_eat.ramen").item).toBe("cafe_table");
  });
});
