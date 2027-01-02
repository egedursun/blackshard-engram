import { describe, expect, it } from "vitest";

import { house } from "../src/house";
import { LEFT_OUT, offersFor } from "../src/owner/offers";
import { CHANNELS } from "../src/tv/channels";
import { placed, unplaced } from "../src/owner/play";
import { framed } from "../src/owner/framing";
import { gameSeat, lookDown } from "../src/owner/first-person";
import { spot } from "../src/anim/spots";

// What F offers the person at an item in first person (owner/offers.ts): the engram's own moves there.
describe("the person's item offers", () => {
  it("offers the synthesizer's meals and drinks as choices, and the coffee machine's drinks", () => {
    const synth = offersFor("synthesizer_food");
    const eat = synth.offers.find((o) => o.id === "eat");
    const drink = synth.offers.find((o) => o.id === "drink");
    expect(eat?.choices.length).toBeGreaterThan(20);
    expect(drink?.choices.every((c) => c.move.startsWith("drink."))).toBe(true);
    expect(eat?.choices.some((c) => c.move === "eat")).toBe(false);
    const coffee = offersFor("coffee_machine").offers;
    expect(coffee).toHaveLength(1);
    expect(coffee[0].choices.some((c) => c.move === "coffee.latte")).toBe(true);
  });

  it("offers the TV's channels, the seats' sitting and lying, and reading with a genre", () => {
    const tv = offersFor("tv").offers;
    expect(tv.map((o) => o.move)).toEqual(["tv"]);
    expect(tv[0].choices.map((c) => c.detail)).toEqual(CHANNELS.map((c) => c.id));
    expect(offersFor("sofa").offers.map((o) => o.move)).toContain("lounge");
    const bed = offersFor("bed").offers.map((o) => o.move);
    expect(bed).toEqual(expect.arrayContaining(["sleep", "read.bed"]));
    expect(offersFor("bookshelf").offers[0].pick).toBe("book");
    expect(offersFor("cinema_seat").offers.every((o) => o.pick === "cinema" && o.choices.length > 0)).toBe(true);
  });

  it("leaves the engram's work, chores, panel games and robot partners out", () => {
    for (const kind of ["hacker_station", "drawing_table", "orb_cabinet", "robot_station", "synthesizer"]) expect(offersFor(kind)).toMatchObject({ work: true, offers: [] });
    expect(offersFor("kitchen_sink").offers).toEqual([]);
    for (const i of house.items) for (const o of offersFor(i.item).offers) for (const m of [o.move, ...o.choices.map((c) => c.move)]) if (m) expect(LEFT_OUT.test(m)).toBe(false);
    expect(offersFor("pool_table").offers.map((o) => o.move)).toEqual(["pool"]);
    // The console's video game is a pastime, not a panel game.
    expect(offersFor("game_console").offers.map((o) => o.move)).toContain("video_game");
    for (const g of ["board_game", "go_game", "never_game", "darts_game", "pong_game"]) expect(LEFT_OUT.test(g)).toBe(true);
  });
});

describe("the person's play placed elsewhere, the look and a game's seat", () => {
  it("places a play rigidly and back (the other side of a table, a seat along a bench)", () => {
    const place = { x: 0.2, y: -0.1, turn: Math.PI, pivot: { x: 1, y: 2 } };
    const p = { x: 1.3, y: 1.4 };
    const q = placed(p, place);
    expect(q.x).toBeCloseTo(0.9, 6);
    expect(q.y).toBeCloseTo(2.5, 6);
    const back = unplaced(q, place);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  it("looks down at what the hands hold, never while lying in bed", () => {
    expect(lookDown("read")).toBeLessThan(-0.3);
    expect(lookDown("coffee.latte")).toBeLessThan(-0.2);
    expect(lookDown("sleep")).toBeCloseTo(0, 9);
  });

  it("seats the person across the Go table, at the chess table in its nook as it can, and stands it at the lanes", () => {
    const go = spot("go_table_1");
    expect(gameSeat("go_table_1", "go_game", { x: go.stand.x, y: go.stand.y, heading: go.look })?.place?.turn).toBeCloseTo(Math.PI, 9);
    const chess = gameSeat("chess_table_1", "board_game", { x: 1.1, y: 22.08, heading: 0 }, { x: 1.9, y: 21.3 });
    expect(chess?.place?.turn ?? chess?.to).toBeDefined();
    const lane = house.items.find((i) => i.item === "bowling_lane")!;
    const at = gameSeat(lane.id, "bowling_game", { x: lane.stand[0], y: lane.stand[1], heading: 0 });
    expect(at?.place).toBeUndefined();
    expect(at?.to).toBeDefined();
  });
});

describe("what the eyes keep in frame while the body does something", () => {
  const inside = (view: { yaw: number; pitch: number; fov: number }, p: { yaw: number; pitch: number }, aspect: number) => {
    const v = ((view.fov * Math.PI) / 180) / 2;
    const h = Math.atan(Math.tan(v) * aspect);
    return Math.abs(p.pitch - view.pitch) <= v + 1e-9 && Math.abs(Math.atan2(Math.sin(p.yaw - view.yaw), Math.cos(p.yaw - view.yaw))) <= h + 1e-9;
  };

  it("keeps a look that already frames everything", () => {
    const out = framed({ yaw: 0, pitch: -0.2 }, [{ yaw: 0.1, pitch: -0.3 }], 68, 1.6);
    expect(out).toEqual({ yaw: 0, pitch: -0.2, fov: 68 });
  });

  it("tilts down just enough for the remote in the lap, and widens when the screen and the lap cannot both fit", () => {
    const screen = { yaw: 0, pitch: -0.05 };
    const remote = { yaw: 0.1, pitch: -0.95 };
    const out = framed({ yaw: 0, pitch: -0.3 }, [screen, remote], 68, 1.6);
    expect(inside(out, screen, 1.6) && inside(out, remote, 1.6)).toBe(true);
    const near = framed({ yaw: 0, pitch: 0 }, [{ yaw: 0, pitch: -0.55 }], 68, 1.6);
    expect(near.fov).toBe(68);
    expect(near.pitch).toBeLessThan(0);
    expect(inside(near, { yaw: 0, pitch: -0.55 }, 1.6)).toBe(true);
  });

  it("turns toward a prop held out to the side", () => {
    const can = { yaw: 1.2, pitch: -0.3 };
    const out = framed({ yaw: 0, pitch: -0.2 }, [can], 68, 1.6);
    expect(out.yaw).toBeGreaterThan(0);
    expect(inside(out, can, 1.6) && inside(out, { yaw: 0, pitch: -0.2 }, 1.6)).toBe(true);
  });
});
