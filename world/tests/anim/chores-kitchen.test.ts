import { describe, expect, it } from "vitest";
import { binShown, sinkShown } from "../../src/anim/kits/chores/kitchen";
import { DISHES } from "../../src/anim/kits/chores/kitchen/dishes";
import { TRASH, TRASH_DROP, TRASH_ENTER, TRASH_LIFT } from "../../src/anim/kits/chores/kitchen/trash";
import { WIPE, WIPE_ENTER } from "../../src/anim/kits/chores/kitchen/wipe";
import { move } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { cutSeconds } from "../../src/anim/play";
import { KITCHEN_PROP } from "../../src/fx/props/chores/kitchen";
import { TABLE_H } from "../../src/items/salon";
import { runFor } from "./harness";

const held = (af: { held: { kind: string; at?: number[]; hand: string | null }[] }, kind: string) => af.held.find((h) => h.kind === kind);
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("kitchen chores", () => {
  it("dishes scrubs a plate held over the basin, puts each washed plate in the rack and the sponge back", () => {
    const m = move("dishes");
    const sink = copiesOf("kitchen_sink")[0];
    const run = runFor(m, sink.id, { loops: 2 });
    const L = DISHES.loopMarks;
    for (const u of [0.1, 0.5, 0.9]) {
      const af = run.actor.at(m.enter + L[3] + (L[4] - L[3]) * u);
      const sp = held(af, "sponge");
      const dish = held(af, "dish_dirty");
      expect(sp?.hand, `scrub ${u}`).toBe("R");
      expect(dish?.hand, `scrub ${u}`).toBe("L");
      const d = Math.hypot(sp!.at![0] - dish!.at![0], sp!.at![1] - dish!.at![1], sp!.at![2] - dish!.at![2]);
      expect(d, `the sponge works on the plate at ${u}`).toBeLessThan(KITCHEN_PROP.dish.r * 2);
    }
    expect(held(run.actor.at(m.enter + L[5] + 0.3), "dish_clean")).toBeTruthy();
    const fx = (t: number) => sinkShown(run.actor.at(t).items[0]);
    expect(fx(0.1).sponge).toBe(1);
    expect(fx(m.enter + 1).sponge).toBe(0);
    expect(fx(m.enter + L[6] + 0.05).dishes).toBe(1);
    expect(fx(m.enter + m.loop + L[6] + 0.05).dishes).toBe(2);
    expect(fx(run.stop! + m.exit - 0.05).sponge).toBe(1);
    const cut = runFor(m, sink.id, { stop: m.enter + 2, cut: true });
    const after = cut.actor.at(m.enter + 2 + cutSeconds(m));
    expect(after.held.filter((h) => h.opacity > 0.001)).toEqual([]);
    expect(sinkShown(cut.actor.at(m.enter + 2 + cutSeconds(m) * 0.95).items[0]).sponge).toBeGreaterThan(0.9);
    expect(gap(after, sink.stand)).toBeLessThan(0.05);
  });

  it("wipe_table takes the wet sponge to the dining table, wipes the top in circles and brings it back to the sink", () => {
    const m = move("wipe_table");
    const sink = copiesOf("kitchen_sink")[0];
    const table = copiesOf("dining_table")[0];
    const run = runFor(m, sink.id, { loops: 1 });
    const seen: number[] = [];
    for (let t = m.enter; t < m.enter + m.loop; t += 0.25) {
      const af = run.actor.at(t);
      const sp = held(af, "sponge")!;
      expect(Math.abs(sp.at![1] - (TABLE_H + KITCHEN_PROP.sponge.h / 2)), `on the table top at ${t.toFixed(2)}`).toBeLessThan(0.002);
      const [x, , z] = sp.at!;
      expect(x > table.box[0] && x < table.box[2] && z > table.box[1] && z < table.box[3], `inside the top at ${t.toFixed(2)}`).toBe(true);
      seen.push(x, z);
    }
    expect(Math.max(...seen.filter((_, i) => i % 2 === 0)) - Math.min(...seen.filter((_, i) => i % 2 === 0))).toBeGreaterThan(WIPE.band.span);
    const walk = run.actor.at(WIPE.sinkMarks[WIPE.sinkMarks.length - 1] + WIPE.walk * 0.5);
    expect(held(walk, "sponge")?.hand).toBe("R");
    expect(sinkShown(run.actor.at(WIPE_ENTER * 0.5).items[0]).sponge).toBe(0);
    expect(gap(run.actor.at(run.end), sink.stand)).toBeLessThan(0.05);
    expect(sinkShown(run.actor.at(run.stop! + m.exit - 0.05).items[0]).sponge).toBe(1);
    const cut = runFor(m, sink.id, { stop: m.enter + 1, cut: true });
    expect(sinkShown(cut.actor.at(m.enter + 1 + cutSeconds(m) * 0.95).items[0]).sponge).toBeGreaterThan(0.9);
  });

  it("trash lifts the full bag, carries it through the door to the chute, drops it in through the flap and fits a fresh bag", () => {
    const m = move("trash");
    const bin = copiesOf("trash_bin")[0];
    const chute = copiesOf("trash_chute")[0];
    const run = runFor(m, bin.id, { loops: 1 });
    const fx = (t: number) => binShown(run.actor.at(t).items[0]);
    expect(fx(TRASH.liftMarks[2]).lid).toBeGreaterThan(1.5);
    expect(fx(TRASH.liftMarks[3] + 0.1).bag).toBe(false);
    const carry = run.actor.at(TRASH_LIFT + TRASH.walk * 0.5);
    expect(held(carry, "trash_bag_tied")?.hand).toBe("L");
    expect(fx(TRASH_LIFT + TRASH.walk * 0.5).lid).toBe(0);
    const open = TRASH_LIFT + TRASH.walk + (TRASH.chuteMarks[2] + TRASH.chuteMarks[3]) / 2;
    expect(fx(open).flap).toBeGreaterThan(0.8);
    expect(gap(run.actor.at(open), chute.stand)).toBeLessThan(0.3);
    expect(held(run.actor.at(TRASH_DROP + 0.2), "trash_bag_tied")?.hand ?? null).toBeNull();
    const gone = run.actor.at(TRASH_LIFT + TRASH.walk + TRASH.chuteMarks[5] - 0.05);
    expect((held(gone, "trash_bag_tied") as { opacity?: number } | undefined)?.opacity ?? 0).toBeLessThan(0.05);
    expect(fx(TRASH_LIFT + TRASH.walk + TRASH.chuteMarks[5] + 0.1).flap).toBe(0);
    expect(fx(TRASH_ENTER - 0.05).bag).toBe(true);
    expect(fx(TRASH_ENTER - 0.05).spare).toBe(false);
    expect(fx(m.enter + 1).lid).toBeGreaterThan(1.5);
    expect(fx(run.stop! + m.exit - 0.05).lid).toBe(0);
    expect(gap(run.actor.at(run.end), bin.stand)).toBeLessThan(0.05);
    const cut = runFor(m, bin.id, { stop: TRASH_LIFT + TRASH.walk + TRASH.chuteMarks[2], cut: true });
    const end = binShown(cut.actor.at(TRASH_LIFT + TRASH.walk + TRASH.chuteMarks[2] + cutSeconds(m) * 0.95).items[0]);
    expect(end.flap).toBeLessThan(0.1);
    expect(end.bag && end.spare).toBe(true);
  });
});
