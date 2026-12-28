import { describe, expect, it } from "vitest";
import { buildCtx } from "../src/anim/actor";
import { move } from "../src/anim/kits";
import { placeOf } from "../src/anim/kits/private/room";
import { copiesOf } from "../src/anim/spots";
import { CHANGING } from "../src/items/spa/dims";
import { storyOf } from "../src/panel/story";
import { SPOT_RULES } from "../src/panel/rooms-data";
import { MOVE_CUES } from "../src/sfx/rules";

const row = (item: string, status: string) => ({
  kind: "life",
  name: "wardrobe",
  item,
  actor: "agent",
  status,
  input: JSON.stringify({ type: "wardrobe", change: ["one_piece=swimsuit/navy", "shoes=barefoot", "socks=no_socks"] }),
  result: null,
});

describe("the changing cabin is a second wardrobe", () => {
  it("dresses on the wardrobe's own move clock with the same held piece and facing", () => {
    const w = move("wardrobe");
    const c = move("wardrobe.cabin");
    expect(c.item).toBe(CHANGING.item);
    expect([c.enter, c.loop, c.exit, c.held, c.facing, c.face]).toEqual([w.enter, w.loop, w.exit, w.held, w.facing, w.face]);
  });

  it("is offered as a place for the same wardrobe pastime", () => {
    expect(SPOT_RULES).toContainEqual(["wardrobe", CHANGING.item]);
  });

  it("dresses inside the cabin, at the mirror, with the hooks in reach", () => {
    const m = move("wardrobe.cabin");
    for (const s of copiesOf(CHANGING.item)) {
      const ctx = buildCtx(m, s.id, { x: s.stand.x, y: s.stand.y, heading: s.look }, null, false);
      expect(placeOf(ctx)).not.toBe(placeOf(buildCtx(move("wardrobe"), copiesOf("wardrobe")[0].id, { x: 0, y: 0, heading: 0 }, null, false)));
      for (const t of [0, 0.7, 1.4, 2.1, 2.7]) {
        const f = m.frame(ctx, "loop", t, { cycle: 0, cut: false, from: null, stopped: null });
        const [x0, y0, x1, y1] = s.box;
        expect(f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1, `${s.id} at ${t}`).toBe(true);
      }
      const out = m.frame(ctx, "exit", m.exit, { cycle: 0, cut: false, from: null, stopped: null });
      expect(Math.hypot(out.x - s.stand.x, out.y - s.stand.y), `${s.id} walks back out`).toBeLessThan(0.05);
    }
  });

  it("writes the same log line wherever the change happened", () => {
    for (const lang of ["tr", "en"] as const)
      for (const status of ["running", "done", "cut"]) expect(storyOf(row("changing_cabin_1", status), lang)).toBe(storyOf(row("wardrobe_1", status), lang));
    expect(storyOf(row("changing_cabin_1", "done"), "tr")).toContain("mayo");
  });

  it("plays the wardrobe's sounds", () => {
    expect(MOVE_CUES["wardrobe.cabin"]).toEqual(MOVE_CUES["wardrobe"]);
  });
});
