import { beforeEach, describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../src/audio/engine";
import { roomOf } from "../src/audio/rooms";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { discoAngle, singLevel, songMs } from "../src/anim/kits/karaoke/fx";
import { LISTEN, SING, singHeld } from "../src/anim/kits/karaoke/moves";
import type { Ctx, Info } from "../src/anim/kits/types";
import { house } from "../src/house";
import { DISCO, STAGE, SINGER } from "../src/items/karaoke/dims";
import { discoAt } from "../src/items/karaoke/index";
import { itemPlacements } from "../src/items/catalog";
import { DEMO_SONG } from "../src/karaoke/demo";
import { lineAt, shownAt } from "../src/karaoke/lyrics";
import { karaokeNow, setKaraoke, songUrl } from "../src/karaoke/now";
import { KaraokePlayer, songFrom, stageSpot } from "../src/karaoke/player";
import { MusicPlayer, jukeboxSpot, playerSpot } from "../src/music/player";
import { playerTracks } from "../src/music/catalogue";
import type { ActivityView, KaraokeView } from "../src/protocol";
import { fakeHost } from "./audio/fake";
import { FakeClock, FakeMedia, makeMedia } from "./music/fakes";

const VIEW: KaraokeView = { ...DEMO_SONG, song_id: "s1" };

function act(id: number, status: ActivityView["status"], extra: Partial<ActivityView> = {}): ActivityView {
  return { activity_id: id, activity: "karaoke", variant: "s1", leisure: true, animation: "karaoke", status, item: "karaoke_stage_1", stops: [], forced: false, engine: false, source: "chat", started_at: 0, ends_at: null, gained: null, at: 0, ...extra };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function engine(): AudioEngine {
  const fake = fakeHost();
  const e = new AudioEngine(fake.host as unknown as AudioHost);
  e.useRooms(roomOf);
  e.watch();
  e.context();
  return e;
}

const ctxOf = (kind: string, i = 0): Ctx => {
  const spot = copiesOf(kind)[i];
  return { move: "", copy: i, spot, stops: [], origin: { x: spot.stand.x, y: spot.stand.y, heading: spot.look }, robot: kind === "karaoke_booth" };
};

const info = (cut = false, stopped: Info["stopped"] = null): Info => ({ cycle: 0, cut, from: null, stopped });

beforeEach(() => {
  FakeMedia.made = [];
  setKaraoke(null);
});

describe("the karaoke lyric screen", () => {
  it("shows the title before the first line, then the line being sung with the one before and the two after, wiped as it goes", () => {
    expect(shownAt(null, 0).idle).toBe(true);
    const before = shownAt(VIEW, 0);
    expect(before.rows.map((r) => r.state)).toEqual(["next", "next"]);
    expect(lineAt(VIEW, 0)).toBe(-1);
    const l = VIEW.lines[3];
    const mid = shownAt(VIEW, (l.at_ms + l.end_ms) / 2);
    expect(mid.rows.map((r) => [r.state, r.text])).toEqual([
      ["past", VIEW.lines[2].text],
      ["now", l.text],
      ["next", VIEW.lines[4].text],
      ["next", VIEW.lines[5].text],
    ]);
    expect(mid.progress).toBeCloseTo(0.5, 1);
    expect(mid.section).toBe("Chorus");
    expect(shownAt(VIEW, l.end_ms + 100).progress).toBe(1);
    expect(shownAt(VIEW, (l.at_ms + l.end_ms) / 2 + 3).key).toBe(mid.key);
  });

  it("counts the song from the end of the walk up, as the world times it", () => {
    expect(songMs({ time: 30, started: 10 }, 9_000)).toBe(11_000);
    expect(songFrom({ started_at: 1_000, at: 20_000 }, 9_000)).toBe(10);
    expect(songFrom({ started_at: null, at: 0 }, 9_000)).toBe(-9);
    expect(DEMO_SONG.lines.every((x, i, all) => x.at_ms < x.end_ms && x.end_ms <= DEMO_SONG.duration_ms && (i === 0 || all[i - 1].end_ms <= x.at_ms))).toBe(true);
  });
});

describe("the karaoke players", () => {
  it("the screen keeps the song of the running karaoke and lets it go when the song ends or is cut", async () => {
    const asked: string[] = [];
    const screen = new KaraokePlayer(null, makeMedia, async (id) => (asked.push(id), VIEW));
    screen.activity(act(1, "walking"));
    expect(asked).toEqual([]);
    screen.activity(act(1, "running"));
    await flush();
    expect(karaokeNow()?.song_id).toBe("s1");
    expect(FakeMedia.made).toHaveLength(0);
    screen.activity(act(1, "done"));
    expect(karaokeNow()).toBeNull();
    screen.snapshot(act(2, "running"));
    await flush();
    expect(karaokeNow()).not.toBeNull();
    screen.snapshot(null);
    expect(karaokeNow()).toBeNull();
  });

  it("the sound joins the engram's own song from the stage where the song is, and waits for the walk up first", async () => {
    const clock = new FakeClock();
    const player = new KaraokePlayer(engine(), makeMedia, async () => VIEW, stageSpot(), clock);
    player.activity(act(3, "running", { started_at: 0, at: 30_000 }));
    await flush();
    const media = FakeMedia.made[0];
    expect(media.src).toBe(songUrl("s1"));
    media.duration = 56;
    media.readyState = 1;
    media.fire("loadedmetadata");
    expect(media.currentTime).toBe(21);
    expect(media.paused).toBe(false);
    player.activity(act(3, "cut"));
    expect(player.view().activity).toBeNull();
    player.activity(act(4, "running", { started_at: 0, at: 2_000 }));
    await flush();
    const late = FakeMedia.made[1];
    expect(late.paused).toBe(true);
    clock.advance(7_000);
    expect(late.paused).toBe(false);
    expect(karaokeNow()).toBeNull();
  });

  it("puts the jukebox's music at the jukebox, not at the salon player", () => {
    const juke = house.items.find((i) => i.item === "jukebox")!;
    expect(jukeboxSpot(juke.id)).not.toBeNull();
    expect(jukeboxSpot("music_player_1")).toBeNull();
    const player = new MusicPlayer(engine(), makeMedia, playerSpot(), new FakeClock());
    player.activity({ ...act(9, "running"), activity: "listen_music", variant: playerTracks("jazz")[0].id, item: juke.id });
    expect(player.view().playing).toBe(playerTracks("jazz")[0].id);
  });
});

describe("the karaoke moves", () => {
  const stage = () => ctxOf("karaoke_stage");

  it("walks up the steps to the singer's place on the stage, faces the room and ends the walk up with the mic at the mouth", () => {
    const m = move("karaoke");
    expect(m.enter * 1000).toBe(9_000);
    const s = stage().spot!;
    const top = m.frame(stage(), "enter", m.enter - 0.01, info());
    const p = s.model(SINGER.x, STAGE.h, SINGER.z);
    expect(Math.hypot(top.x - p[0], top.y - p[2])).toBeLessThan(0.05);
    expect(top.rootY).toBeCloseTo(STAGE.h, 3);
    expect(Math.abs(Math.atan2(Math.sin(top.heading - s.poseLook), Math.cos(top.heading - s.poseLook)))).toBeLessThan(0.05);
    expect(top.held.map((h) => h.kind)).toEqual(["karaoke_mic"]);
    expect(m.frame(stage(), "enter", 0.1, info()).rootY ?? 0).toBe(0);
    const loop = m.frame(stage(), "loop", 3.3, info());
    expect(loop.held[0].kind).toBe("karaoke_mic");
    const end = m.frame(stage(), "exit", m.exit - 0.01, info());
    expect(Math.hypot(end.x - s.stand.x, end.y - s.stand.y)).toBeLessThan(0.05);
    expect(end.rootY ?? 0).toBeCloseTo(0, 3);
    expect(end.held).toEqual([]);
  });

  it("holds the mic only between taking it off the stand and putting it back, and never when the song is cut before it was taken", () => {
    expect(singHeld("enter", SING.grab[0] - 0.1, false, null)).toBe(0);
    expect(singHeld("enter", SING.grab[1], false, null)).toBe(1);
    expect(singHeld("loop", 2, false, null)).toBe(1);
    expect(singHeld("exit", SING.bow + SING.put, false, null)).toBe(0);
    expect(singHeld("exit", 0.2, true, { phase: "enter", t: 2 })).toBe(0);
    expect(singHeld("exit", 0.2, true, { phase: "loop", t: 2 })).toBe(1);
    expect(singLevel({ move: "karaoke", phase: "loop", t: 1, cut: false })).toBe(1);
    expect(singLevel({ move: "film", phase: "loop", t: 1, cut: false })).toBe(0);
    const early = move("karaoke").frame(stage(), "exit", 0.3, info(true, { phase: "enter", t: 0.3 }));
    expect(early.held).toEqual([]);
  });

  it("a listening robot sits in the booth facing the stage and claps only after a song that ended", () => {
    const m = move("karaoke.robot");
    const ctx = ctxOf("karaoke_booth");
    const s = ctx.spot!;
    const sat = m.frame(ctx, "loop", 1, info());
    expect(Math.hypot(sat.x - s.pose.x, sat.y - s.pose.y)).toBeLessThan(0.05);
    expect(Math.abs(Math.atan2(Math.sin(sat.heading - s.poseLook), Math.cos(sat.heading - s.poseLook)))).toBeLessThan(0.05);
    const clap = m.frame(ctx, "exit", LISTEN.clap / 2, info());
    const cut = m.frame(ctx, "exit", LISTEN.clap / 2, info(true, { phase: "loop", t: 1 }));
    expect(clap.hands.L?.w ?? 0).toBeGreaterThan(0.5);
    expect(Math.hypot(cut.x - clap.x, cut.y - clap.y) + Math.abs(cut.heading - clap.heading)).toBeGreaterThan(0);
    const home = m.frame(ctx, "exit", m.exit - 0.01, info());
    expect(Math.hypot(home.x - s.stand.x, home.y - s.stand.y)).toBeLessThan(0.05);
  });

  it("turns the mirrored ball with the song, whole turns a loop, from where it hangs still and back to it on every way out", () => {
    const turn = 2 * Math.PI;
    const at = (phase: "enter" | "loop" | "exit" | "idle", t: number, cut = false, stopped: Info["stopped"] = null) => discoAngle({ move: "karaoke", phase, t, cut, stopped });
    const still = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    expect(at("idle", 0)).toBe(0);
    expect(discoAngle({ move: "film", phase: "loop", t: 1, cut: false, stopped: null })).toBe(0);
    expect(at("enter", SING.grab[0])).toBe(0);
    expect(at("loop", 0)).toBeCloseTo(at("enter", SING.enter), 9);
    expect(at("loop", SING.loop) - at("loop", 0)).toBeCloseTo(turn * DISCO.turns, 9);
    const ways: [boolean, NonNullable<Info["stopped"]>][] = [
      [false, { phase: "loop", t: 0 }],
      [false, { phase: "loop", t: SING.loop * 0.6 }],
      [true, { phase: "loop", t: SING.loop * 0.3 }],
      [true, { phase: "enter", t: SING.grab[0] - 0.5 }],
      [true, { phase: "enter", t: (SING.grab[0] + SING.enter) / 2 }],
    ];
    for (const [cut, stopped] of ways) {
      const from = stopped.phase === "loop" ? at("loop", stopped.t) : at("enter", stopped.t);
      expect(at("exit", 0, cut, stopped)).toBeCloseTo(from, 9);
      expect(still(at("exit", cut ? SING.fade : SING.bow + SING.put, cut, stopped))).toBeLessThan(1e-9);
      let last = from;
      for (let t = 0; t <= SING.exit; t += 1 / 60) {
        const a = at("exit", t, cut, stopped);
        expect(a).toBeGreaterThanOrEqual(last - 1e-12);
        last = a;
      }
    }
  });

  it("hangs the mirrored cube over the middle of the hall, in front of the stage", () => {
    const p = itemPlacements().find((x) => x.kind === "karaoke_stage")!;
    const d = discoAt(p);
    const booths = house.items.filter((i) => i.item === "karaoke_booth");
    expect(d.x).toBeGreaterThan(p.box[2]);
    expect(d.x).toBeLessThan(Math.min(...booths.map((b) => b.box[0])));
    expect(Math.abs(d.z - (p.box[1] + p.box[3]) / 2)).toBeLessThan(0.01);
  });
});
