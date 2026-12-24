import { describe, expect, it } from "vitest";
import { parseView } from "../src/view";

describe("dev framings", () => {
  it("reads room, item and corridor framings", () => {
    expect(parseView("?view=room:salon", false).focus).toEqual({ kind: "room", id: "salon" });
    expect(parseView("?view=item:robot_bay_10", false).focus).toEqual({ kind: "item", id: "robot_bay_10" });
    expect(parseView("?view=corridor:2", false).focus).toEqual({ kind: "corridor", id: "2" });
    expect(parseView("?view=item:", false).focus).toBeNull();
    expect(parseView("?view=item:tezgah%231", false).focus).toEqual({ kind: "item", id: "tezgah#1" });
    expect(parseView("?view=area:-2,4,3,9,1.5,-1.1", false).focus).toEqual({ kind: "area", id: "-2,4,3,9,1.5,-1.1" });
    expect(parseView("?view=house", false).view).toBe("house");
    expect(parseView("", false).view).toBe("follow");
  });

  it("reads a frozen time and a dev actor position", () => {
    const o = parseView("?t=12&actor=10.5,3.25&hud=0", true);
    expect(o.frozenAt).toBe(12);
    expect(o.actor).toEqual({ x: 10.5, y: 3.25 });
    expect(o.hud).toBe(false);
    expect(o.reducedMotion).toBe(true);
    expect(parseView("?actor=x,1", false).actor).toBeNull();
  });

  it("a room demo takes how many sit at the table and who is lit", () => {
    expect(parseView("?anim=engram_room_ask&people=9&lit=1,3,12", false).demo?.seats).toEqual({ people: 9, lit: [1, 3] });
    expect(parseView("?anim=engram_room_open&people=4", false).demo?.seats).toEqual({ people: 4, lit: [0, 1, 2, 3] });
    expect(parseView("?anim=engram_room_open", false).demo?.seats).toBeNull();
  });
});
