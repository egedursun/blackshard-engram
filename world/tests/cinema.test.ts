import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalog from "../assets/cinema.json";
import { toWorld } from "../src/anim/frame";
import { ANKLE } from "../src/anim/ik";
import { MOVES } from "../src/anim/kits";
import { enterFrame, exitFrame, wayOf, WATCH, WATCH_IDS, ROBOT_WATCH } from "../src/anim/kits/cinema/seat";
import { copiesOf } from "../src/anim/spots";
import { exitSeconds } from "../src/anim/play";
import { SCENES, paintCinema } from "../src/cinema/paint";
import { lightsDown, SHOW } from "../src/cinema/stage";
import { house } from "../src/house";
import { CINEMA, rowOfSeat, rowOfTier } from "../src/items/cinema/dims";
import { GAMEROOM_GEAR } from "../src/items/gameroom-gear";
import { TV } from "../src/items/tv";
import { Raster } from "../src/tv/raster";

const ROOT = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

function floorAt(x: number, y: number): number {
  const T = CINEMA.tier;
  let h = 0;
  for (const o of house.obstacles.filter((o) => o.name === "sinema basamagi")) {
    const [x0, y0, x1, y1] = o.box;
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    const row = rowOfTier(y1 - y0);
    const core0 = y0 + row.steps * T.run;
    const core1 = y1 - row.steps * T.run;
    if (y >= core0 && y <= core1) return row.lift;
    if (x > x0 + T.lane) return row.lift;
    const out = y < core0 ? core0 - y : y - core1;
    const step = Math.floor(out / T.run);
    h = row.lift - step * T.rise;
  }
  return h;
}

describe("the cinema", () => {
  it("has the biggest screen in the house, about 5 m wide and several times the salon TV", () => {
    const others = [TV.active.w, GAMEROOM_GEAR.media.tv[0]];
    expect(CINEMA.screen.w).toBeGreaterThanOrEqual(4.8);
    expect(CINEMA.screen.w).toBeLessThanOrEqual(5.6);
    for (const w of others) expect(CINEMA.screen.w / w, String(w)).toBeGreaterThanOrEqual(2.5);
    const screenBox = house.items.find((i) => i.item === "cinema_screen")!.box;
    expect(screenBox[3] - screenBox[1]).toBeGreaterThan(CINEMA.screen.w);
    expect(CINEMA.screen.cols / CINEMA.screen.rows).toBeCloseTo(CINEMA.screen.w / CINEMA.screen.h, 0);
  });

  it("never writes a real title on the screen: the client ships no catalogue and the painter draws no text", () => {
    const src = files(join(ROOT, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
    for (const f of src) expect(readFileSync(f, "utf8"), f).not.toMatch(/assets\/cinema\.json/);
    const paint = readFileSync(join(ROOT, "src/cinema/paint.ts"), "utf8");
    expect(paint).not.toMatch(/tv\/font|\btext\(|centred\(|lower\(|bug\(/);
    const titles = catalog.kinds.flatMap((k) => k.genres.flatMap((g) => g.titles.flatMap((t) => [t.title.tr, t.title.en])));
    for (const f of src) {
      const s = readFileSync(f, "utf8");
      for (const t of titles) if (t.length > 6) expect(s.includes(`"${t}"`), `${f} names ${t}`).toBe(false);
    }
    const a = new Raster(CINEMA.screen.cols, CINEMA.screen.rows);
    const b = new Raster(CINEMA.screen.cols, CINEMA.screen.rows);
    paintCinema(a, { channel: SHOW.channel, program: "crime", since: 0, lines: [], lang: "tr" }, 5);
    paintCinema(b, { channel: SHOW.channel, program: "crime", since: 0, lines: ["Baba", "The Godfather"], lang: "en" }, 5);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });

  it("paints an abstract scene for every genre the server can pick, and each differs from the others", () => {
    expect(Object.keys(SCENES).sort()).toEqual(catalog.genres.map((g) => g.id).sort());
    const seen = new Set<string>();
    for (const g of Object.keys(SCENES)) {
      const r = new Raster(CINEMA.screen.cols, CINEMA.screen.rows);
      paintCinema(r, { channel: SHOW.channel, program: g, since: 0, lines: [], lang: "tr" }, 4);
      const key = Buffer.from(r.data).toString("base64");
      expect(seen.has(key), g).toBe(false);
      seen.add(key);
    }
  });

  it("dims the room as the engram sits, keeps it dark through the showing and lifts the lights on any exit, cut included", () => {
    expect(lightsDown({ phase: "enter", t: 0, cut: false })).toBe(0);
    expect(lightsDown({ phase: "enter", t: WATCH.enter - WATCH.sit - 0.1, cut: false })).toBe(0);
    expect(lightsDown({ phase: "enter", t: WATCH.enter, cut: false })).toBeCloseTo(1, 6);
    expect(lightsDown({ phase: "loop", t: 3, cut: false })).toBe(1);
    for (const cut of [false, true]) {
      expect(lightsDown({ phase: "exit", t: 0, cut })).toBe(1);
      expect(lightsDown({ phase: "exit", t: SHOW.fadeOut, cut })).toBe(0);
    }
    expect(lightsDown({ phase: "idle", t: 0, cut: false })).toBe(0);
  });

  it("walks out of a tiered seat in full even when cut, and only moves whose exit is a real walk out of their room do", () => {
    const tiers = "The exit climbs down the cinema's stepped tiers and walks the row to the aisle; squeezed into a cut's second, the feet would skip steps.";
    const reasons: Record<string, string> = {
      ...Object.fromEntries([...WATCH_IDS, ROBOT_WATCH].map((id) => [id, tiers])),
      bowling_game:
        "The exit either rises from the bucket seat, which takes a second on its own, and walks to the alley's stand point, or walks up to 1.8 m back from the ball return, the address or the foul line; a cut's 0.8 to 1 second cannot hold that without gliding.",
      // The park's calm pastimes (anim/kits/park/calm-*.ts).
      ...Object.fromEntries(
        ["read.park_bench", "read.park_lawn", "park_sketch", "park_yoga", "park_meditation"].map((id) => [
          id,
          "A park trip carries its book, sketchbook or mat home: it gets up, walks back to the book exchange or the mat rack (up to the move's walk budget, several metres) and puts the copy back in its place; the walk back alone cannot fit a cut's second.",
        ]),
      ),
      park_lawn: "Getting up from lying on the grass takes several seconds: sitting up from the back, drawing the knees in and standing up off the ground; squeezed into a cut's second the body would fold through the turf.",
      park_pond: "Getting up from the jetty's end takes several seconds: the legs swing back in over the edge from above the water, the body turns and stands up on the deck and walks off it; a cut's second would pass the feet through the planks.",
      "park_music.park_bench": "Taking the headphones off, folding them into the pocket and standing up off the bench takes a few seconds; a cut's second would leave the pair hanging in the air.",
      // The spa's pastimes and the karaoke stage (already walk-out moves on main, listed here so the gate holds).
      swim: "The exit swims to the steps, climbs out of the pool and walks off the deck; a cut's second cannot climb the steps.",
      poolside: "The exit swings the legs off the lounger, stands and walks off the pool deck; a cut's second would fold the legs through the lounger.",
      sauna: "The exit climbs down from the sauna's bench tier and walks out through its door; a cut's second would skip the steps.",
      steam_room: "The exit stands from the steam room's bench and walks out through its door; a cut's second would pass through the bench.",
      jacuzzi: "The exit climbs out over the jacuzzi's rim and steps down; a cut's second would pass the legs through the rim.",
      massage: "The exit turns over, sits up and gets off the massage table; a cut's second would pass the body through the table.",
      "massage.chair": "The exit sits up out of the massage chair's cradle and stands; a cut's second would pass the body through the chair.",
      karaoke: "The exit hangs the microphone up and walks down off the karaoke stage; a cut's second would skip the stage step.",
      "karaoke.robot": "The robot's exit hangs the microphone up and walks down off the stage back to its booth; a cut's second would skip the stage step.",
      // The park's laps, bars and stretching (anim/kits/park/exercise-*.ts).
      park_walk: "A walking lap can be stopped anywhere on the loop: the exit brakes on the lane and walks the shorter way back to the trail board (tens of metres), which no cut's second can hold.",
      "exercise.park_run": "A running lap can be stopped anywhere on the loop: the exit slows from a run on the lane and walks the shorter way back to the start post (tens of metres), which no cut's second can hold.",
      "exercise.park_dips": "Lowering out of support between the parallel bars and stepping back out past the posts takes seconds; in a cut's second the feet would drop through the footings or the arms through the rails.",
      "exercise.park_stretch": "Unhooking a heel from the low rail and stepping back from the stretching rail takes seconds; in a cut's second the leg would sweep through the rail.",
      // The park buffet's picnic and thermos (anim/kits/park/buffet-*.ts).
      ...Object.fromEntries(
        MOVES.filter((m) => m.id.startsWith("park_picnic.") || m.id.startsWith("park_thermos.")).map((m) => [
          m.id,
          "A picnic or thermos carries its order home: it packs up (the blanket folded and strapped, the cup screwed on), walks back to the buffet counter (up to the move's walk budget) and sets it down there; the walk back alone cannot fit a cut's second.",
        ]),
      ),
      "park_music.park_lawn": "Taking the headphones off, folding them into the pocket and getting up from sitting on the grass takes a few seconds; a cut's second would leave the pair hanging in the air and fold the legs through the turf.",
    };
    const walking = MOVES.filter((m) => m.walkOut).map((m) => m.id).sort();
    expect(walking).toEqual(Object.keys(reasons).sort());
    for (const id of walking) {
      const m = MOVES.find((x) => x.id === id)!;
      expect(exitSeconds(m, true)).toBe(m.exit);
    }
  });

  it("sizes every seat and tier from its row: the deeper back rows sit higher", () => {
    for (const s of house.items.filter((i) => i.item === "cinema_seat")) {
      const depth = s.box[2] - s.box[0];
      const row = rowOfSeat(depth);
      expect(Math.abs(row.seat - depth), s.id).toBeLessThan(0.005);
      expect(floorAt(s.pose[0], s.pose[1]), s.id).toBeCloseTo(row.lift, 6);
    }
    expect(CINEMA.rows.map((r) => r.lift)).toEqual([0.2, 0.4, 0.6]);
  });

  it("plants each foot on its step while climbing and walking the row: never inside a step, never floating", () => {
    const problems: string[] = [];
    for (const s of copiesOf("cinema_seat")) {
      for (const from of [s.stand, s.alt!.stand]) {
        const w = wayOf(s, from);
        const check = (t: number, f: ReturnType<typeof enterFrame>, what: string) => {
          for (const side of ["L", "R"] as const) {
            const foot = f.feet[side];
            if (!foot) continue;
            const p = toWorld(f, foot.p);
            const sole = p[1] - ANKLE + (f.rootY ?? 0);
            const floor = Math.max(floorAt(p[0], p[2]), floorAt(p[0] + 0.05, p[2]), floorAt(p[0] - 0.05, p[2]));
            if (sole < floorAt(p[0], p[2]) - 0.02) problems.push(`${s.id} ${what} ${t.toFixed(2)} ${side} sole ${sole.toFixed(3)} under ${floor.toFixed(3)}`);
          }
        };
        const step = 1 / 30;
        let prev: Record<string, number[]> = {};
        for (let t = 0; t <= WATCH.enter; t += step) {
          const f = enterFrame(w, t);
          check(t, f, "enter");
          for (const side of ["L", "R"] as const) {
            const foot = f.feet[side];
            if (!foot) continue;
            const p = toWorld(f, foot.p);
            const sole = p[1] - ANKLE + (f.rootY ?? 0);
            const was = prev[side];
            const still = was && Math.hypot(p[0] - was[0], p[2] - was[2]) < 0.0005 && Math.abs(sole - was[1]) < 0.0005;
            if (still && (f.rootY ?? 0) < w.lift - 1e-6 && sole > floorAt(p[0], p[2]) + 0.015) problems.push(`${s.id} enter ${t.toFixed(2)} ${side} floats ${(sole - floorAt(p[0], p[2])).toFixed(3)}`);
            prev[side] = [p[0], sole, p[2]];
          }
        }
        prev = {};
        for (let t = 0; t <= WATCH.exit; t += step) check(t, exitFrame(w, t, { cycle: 0, cut: false, from: null, stopped: null }), "exit");
        for (const stop of [3, 5, 6.5, 8]) for (let t = 0; t <= WATCH.exit; t += step) check(t, exitFrame(w, t, { cycle: 0, cut: true, from: null, stopped: { phase: "enter", t: stop } }), `cut@${stop}`);
      }
    }
    expect(problems.slice(0, 12)).toEqual([]);
  });

  it("keeps the engram in its row's lane while it walks to and from the seat, clear of the seats in front and behind", () => {
    const problems: string[] = [];
    for (const s of copiesOf("cinema_seat")) {
      const w = wayOf(s);
      const row = rowOfSeat(s.place.d);
      const x0 = s.box[0] - CINEMA.tier.lane;
      for (let t = 0; t <= WATCH.enter; t += 1 / 20) {
        const f = enterFrame(w, t);
        if ((f.rootY ?? 0) < row.lift - 1e-6) continue;
        if (Math.abs(f.y - s.pose.y) < 0.5) continue;
        if (f.x < x0 + 0.12 || f.x > x0 + CINEMA.tier.lane - 0.12) problems.push(`${s.id} at ${t.toFixed(2)} x ${(f.x - x0).toFixed(3)}`);
      }
    }
    expect(problems.slice(0, 8)).toEqual([]);
  });
});
