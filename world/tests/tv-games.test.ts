import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import catalog from "../assets/games.json";
import type { ItemFx } from "../src/anim/actor";
import { GAME_SCREEN, GameDirector, gameLit, gameView } from "../src/fx/game-show";
import { TvDirector } from "../src/fx/tv-show";
import * as font from "../src/tv/font";
import { GAME, GAMES, GAME_IDS, paintGame } from "../src/tv/games";
import { CARD, paint } from "../src/tv/paint";
import { Raster } from "../src/tv/raster";
import { parseView } from "../src/view";

vi.mock("../src/tv/font", async (load) => {
  const real = await load<typeof import("../src/tv/font")>();
  return { ...real, text: vi.fn(real.text), centred: vi.fn(real.centred), bitmap: vi.fn(real.bitmap) };
});

const SPEC = ["platform", "racing", "action", "adventure", "rpg", "strategy", "simulation", "farming", "city_building", "sports", "fighting", "shooter", "survival", "horror", "puzzle", "rhythm", "card", "retro_arcade"];
const W = 128;
const H = 72;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function frame(program: string, t: number): Raster {
  const r = new Raster(W, H);
  paintGame(r, { channel: GAME_SCREEN.channel, program, since: 0, lines: [], lang: "tr" }, t);
  return r;
}

function differs(a: Raster, b: Raster): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++;
  return n;
}

function fx(phase: ItemFx["phase"], t: number, o: Partial<ItemFx> = {}): ItemFx {
  return { id: "game_console_1", move: GAME_SCREEN.move, phase, t, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false, tv: gameView("racing"), ...o };
}

describe("console game programmes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("has a blocky programme for each of the eighteen genres of the spec and the server's list", () => {
    expect(catalog.genres.map((g) => g.id)).toEqual(SPEC);
    expect(GAME_IDS).toEqual(SPEC);
    expect(Object.keys(GAMES).sort()).toEqual([...SPEC].sort());
    for (const id of SPEC) expect(GAMES[id], id).toBeTypeOf("function");
  });

  it("paints every pixel of every frame, from the boot screen through play", () => {
    for (const id of SPEC)
      for (const t of [0.2, GAME.boot + 0.1, 5.3, 17.9, 61.7, 433.3]) {
        const r = frame(id, t);
        let bare = 0;
        for (let i = 3; i < r.data.length; i += 4) if (r.data[i] !== 255) bare++;
        expect(bare, `${id} at ${t}`).toBe(0);
      }
  });

  it("moves: two moments of the same game differ, and it never stands still for long", () => {
    for (const id of SPEC) {
      expect(differs(frame(id, 4), frame(id, 6.5)), id).toBeGreaterThan(20);
      let still = 0;
      for (let k = 0; k < 24; k++) if (differs(frame(id, 3 + k / 12), frame(id, 3 + (k + 1) / 12)) === 0) still++;
      expect(still, id).toBeLessThan(6);
    }
  });

  it("reads as its own genre: every programme looks different from every other", () => {
    const shots = SPEC.map((id) => frame(id, 6.2));
    for (let a = 0; a < SPEC.length; a++) for (let b = a + 1; b < SPEC.length; b++) expect(differs(shots[a], shots[b]), `${SPEC[a]} vs ${SPEC[b]}`).toBeGreaterThan((W * H) / 3);
  });

  it("never draws text, numbers or glyphs, whatever the clone named", () => {
    for (const id of [...SPEC, "Some Real Game Title"]) for (const t of [0.3, 2.2, 7.7, 31.4]) frame(id, t);
    expect(vi.mocked(font.text)).not.toHaveBeenCalled();
    expect(vi.mocked(font.centred)).not.toHaveBeenCalled();
    expect(vi.mocked(font.bitmap)).not.toHaveBeenCalled();
    const dir = join(root, "src", "tv", "games");
    const files = [join(root, "src", "tv", "games.ts"), ...readdirSync(dir).map((f) => join(dir, f))];
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/from "\.\.?\/(\.\.\/)?font"|\bupper\(|\btext\(/);
  });

  it("opens on a short boot screen, the same for every genre, then fades into the game", () => {
    const boot = frame("racing", 0.6);
    for (const id of SPEC) expect(differs(frame(id, 0.6), boot), id).toBe(0);
    for (const id of SPEC) expect(differs(frame(id, GAME.boot + GAME.fade + 0.5), boot), id).toBeGreaterThan(W * H * 0.3);
  });

  it("plays its fallback genre for a programme it does not know, never a title", () => {
    expect(differs(frame("Some Real Game Title", 5), frame(GAME.fallback, 5))).toBe(0);
  });
});

describe("what drives the game room screen", () => {
  it("lights only while the video game runs, after the console wakes, and goes dark at once on a cut", () => {
    expect(gameLit(fx("enter", GAME_SCREEN.on - 0.01))).toBe(false);
    expect(gameLit(fx("enter", GAME_SCREEN.on + 0.01))).toBe(true);
    expect(gameLit(fx("loop", 0))).toBe(true);
    expect(gameLit(fx("exit", GAME_SCREEN.off - 0.01))).toBe(true);
    expect(gameLit(fx("exit", GAME_SCREEN.off + 0.01))).toBe(false);
    expect(gameLit(fx("exit", 0, { cut: true }))).toBe(false);
    expect(gameLit(fx("idle", 0))).toBe(false);
  });

  it("shows the genre the server sent, timed from the moment the screen lit", () => {
    const d = new GameDirector();
    expect(d.show([fx("enter", 0.5)], 100, "tr", null)).toBeNull();
    const on = d.show([fx("enter", GAME_SCREEN.on + 0.4)], 100, "en", null)!;
    expect(on).toMatchObject({ channel: GAME_SCREEN.channel, program: "racing", lines: [], lang: "en" });
    expect(100 - on.since).toBeCloseTo(0.4, 5);
    const later = d.show([fx("loop", 2, { cycle: 3 })], 140, "tr", null)!;
    expect(later.program).toBe("racing");
    expect(140 - later.since).toBeGreaterThan(3 * 2);
    expect(d.show([fx("exit", 1)], 150, "tr", null)).toBeNull();
    expect(d.show([], 151, "tr", null)).toBeNull();
  });

  it("uses the demo genre only when no game came with the move, and ignores any other channel", () => {
    const d = new GameDirector();
    expect(d.show([fx("loop", 1, { tv: null })], 10, "tr", gameView("puzzle"))).toMatchObject({ program: "puzzle" });
    expect(d.show([fx("loop", 1, { tv: null })], 10, "tr", null)).toBeNull();
    expect(d.show([fx("loop", 1, { tv: { channel: "belgesel", program: "okyanus_derinlikleri", lines: { tr: [], en: [] } } })], 10, "tr", null)).toBeNull();
  });

  it("never reaches the salon television, and the salon's shows never reach the game room", () => {
    const tv = new TvDirector();
    expect(tv.show([fx("loop", 1)], 10, "tr", null)).toBeNull();
    expect(tv.show([fx("loop", 1)], 10, "tr", { channel: "belgesel", program: "", lines: { tr: [], en: [] } })).toBeNull();
    const salon = fx("loop", 1, { id: "tv_1", move: "tv", tv: { channel: "belgesel", program: "okyanus_derinlikleri", lines: { tr: [], en: [] } } });
    expect(new GameDirector().show([salon], 10, "tr", gameView("racing"))).toBeNull();
    const r = new Raster(W, H);
    paint(r, { channel: GAME_SCREEN.channel, program: "racing", since: 0, lines: [], lang: "tr" }, 3);
    expect(r.get(2, 2)).toEqual(CARD.bars[0]);
  });

  it("takes a game=<genre> query for stills of the game room screen", () => {
    expect(parseView("?view=room:oyun&game=farming", false).game).toBe("farming");
    expect(parseView("?view=room:oyun", false).game).toBeNull();
  });
});
