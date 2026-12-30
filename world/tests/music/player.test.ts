import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { roomOf } from "../../src/audio/rooms";
import { roomBox } from "../../src/house";
import { OCCLUSION } from "../../src/audio/rules";
import { playerTracks, musicUrl } from "../../src/music/catalogue";
import { jobCame, MusicPlayer, needleWait, playerSpot, recordSpot } from "../../src/music/player";
import { PLAYER } from "../../src/music/rules";
import { NEEDLE } from "../../src/anim/kits/music/record";
import type { ActivityView } from "../../src/protocol";
import { FakeContext, fakeHost, type FakeGain } from "../audio/fake";
import { FakeClock, FakeMedia, makeMedia } from "./fakes";

function setup() {
  const fake = fakeHost();
  const engine = new AudioEngine(fake.host as unknown as AudioHost);
  engine.useRooms(roomOf);
  engine.watch();
  engine.context();
  const clock = new FakeClock();
  const player = new MusicPlayer(engine, makeMedia, playerSpot(), clock);
  return { engine, clock, player, ctx: FakeContext.made[FakeContext.made.length - 1] };
}

function music(id: number, status: ActivityView["status"], variant: string | null): ActivityView {
  return { activity_id: id, activity: "listen_music", variant, leisure: true, animation: "listen_music", status, item: "music_player_1", stops: [], forced: false, engine: false, source: "chat", started_at: 0, ends_at: null, gained: null, at: 0 };
}

beforeEach(() => {
  FakeMedia.made = [];
});

describe("the salon music player", () => {
  it("joins a song where it is when the screen reconnects mid-song, and a snapshot without it stops what was left playing", () => {
    const { player } = setup();
    const jazz = playerTracks("jazz")[0];
    player.snapshot({ ...music(5, "running", jazz.id), started_at: 1_000, at: 91_000 });
    const media = FakeMedia.made[0];
    media.duration = 600;
    media.readyState = 1;
    media.fire("loadedmetadata");
    expect(media.currentTime).toBe(90);
    expect(media.paused).toBe(false);
    player.snapshot({ ...music(6, "running", "coffee"), activity: "coffee" });
    expect(player.view().playing).toBeNull();
    player.activity(music(7, "running", jazz.id));
    expect(FakeMedia.made[1].currentTime).toBe(0);
    player.snapshot(null);
    expect(player.view().playing).toBeNull();
  });

  it("does not start a song a reconnecting screen would join after its end", () => {
    const { player } = setup();
    const jazz = playerTracks("jazz")[0];
    player.snapshot({ ...music(8, "running", jazz.id), started_at: 0, at: 700_000 });
    const media = FakeMedia.made[0];
    media.duration = 600;
    media.fire("loadedmetadata");
    expect(media.paused).toBe(true);
  });

  it("plays the track the world chose for the music pastime, from the player itself", () => {
    const { player, engine } = setup();
    const jazz = playerTracks("jazz")[0];
    player.activity(music(1, "walking", jazz.id));
    expect(player.view().playing).toBeNull();
    player.activity(music(1, "running", jazz.id));
    expect(player.view().playing).toBe(jazz.id);
    const media = FakeMedia.made[0];
    expect(media.src).toBe(musicUrl(jazz));
    expect(media.paused).toBe(false);
    expect(engine.playing("music")).toBe(true);
    const spot = playerSpot();
    expect(roomOf(spot)).toBe("salon");
    player.activity(music(1, "running", jazz.id));
    expect(FakeMedia.made).toHaveLength(1);
  });

  it("is heard from where the player stands: full beside it, quieter far off, muffled from another room", () => {
    const { player, engine, ctx } = setup();
    const t = playerTracks("rock")[0];
    const spot = playerSpot();
    engine.listen(spot.x, spot.z, 10);
    player.activity(music(2, "running", t.id));
    const gains = ctx.gains as FakeGain[];
    const hearing = gains[gains.length - 1];
    expect(hearing.gain.value).toBe(1);
    engine.listen(spot.x + 30, spot.z, 10);
    expect(hearing.gain.value).toBeLessThan(0.5);
    const [x0, y0, x1, y1] = roomBox("lab");
    engine.listen((x0 + x1) / 2, (y0 + y1) / 2, 10);
    expect(player.heard()).toMatchObject({ occluded: true, cutoff: OCCLUSION.cutoff });
    engine.listen(spot.x, spot.z, 10);
    expect(player.heard()).toMatchObject({ occluded: false, gain: 1 });
  });

  it("goes quiet softly when a job cuts the pastime, keeps going once the dance is done, and stops when the next job begins", () => {
    const { player, clock } = setup();
    const [a, b] = playerTracks("funk");
    player.activity(music(3, "running", a.id));
    player.activity(music(3, "cut", a.id));
    expect(player.view().playing).toBeNull();
    expect(player.view().fading).toBe(1);
    expect(FakeMedia.made[0].paused).toBe(false);
    clock.advance(PLAYER.fadeOutSeconds * 1000 + PLAYER.releaseMs);
    expect(FakeMedia.made[0].paused).toBe(true);
    expect(player.view().fading).toBe(0);
    player.activity(music(4, "running", b.id));
    player.activity(music(4, "done", b.id));
    expect(player.view()).toMatchObject({ playing: b.id, done: true });
    player.agent({ state: "working", group: "idle_time" });
    expect(player.view().playing).toBe(b.id);
    player.agent({ state: "thinking", group: null });
    expect(player.view().playing).toBeNull();
    expect(jobCame({ state: "working", group: "tool" })).toBe(true);
    expect(jobCame({ state: "walking", group: null })).toBe(false);
  });

  it("lets a new track take over, ignores tracks it does not ship and other activities, and frees each element when done", () => {
    const { player, clock } = setup();
    const [a, b] = playerTracks("latin");
    player.activity(music(5, "running", a.id));
    player.activity(music(6, "running", b.id));
    expect(player.view().playing).toBe(b.id);
    player.activity(music(7, "running", "no-such-track"));
    expect(player.view().playing).toBe(b.id);
    player.activity({ ...music(8, "running", a.id), activity: "coffee" });
    expect(player.view().playing).toBe(b.id);
    FakeMedia.made[1].finish();
    expect(player.view().playing).toBeNull();
    clock.advance(PLAYER.fadeOutSeconds * 1000 + PLAYER.releaseMs);
    expect(FakeMedia.made.every((m) => m.paused && m.src === "")).toBe(true);
    expect(FakeMedia.made).toHaveLength(2);
  });
});

describe("music stays within the startup and memory budgets", () => {
  it("streams one element per track instead of decoding whole files, and the screen loads it only when needed", () => {
    const root = join(__dirname, "..", "..", "src");
    for (const file of ["music/player.ts", "music/director.ts", "music/catalogue.ts"]) {
      const code = readFileSync(join(root, file), "utf8");
      expect(code, file).not.toMatch(/decodeAudioData|arrayBuffer\(|fetch\(/);
    }
    const main = readFileSync(join(root, "main.ts"), "utf8");
    expect(main).not.toMatch(/^import[^;]*["']\.\/music\//m);
    expect(main).toMatch(/import\("\.\/music\/start"\)/);
  });
});

describe("the record player in the music room", () => {
  const record = (id: number, status: ActivityView["status"], variant: string, ran = 0): ActivityView => ({ ...music(id, status, variant), animation: "music.record_shelf", item: "record_shelf_1", started_at: 1_000, at: 1_000 + ran });

  it("starts the record once the needle is down, heard from the record shelf in the music room", () => {
    const { player, engine } = setup();
    const t = playerTracks("jazz")[1];
    player.activity(record(7, "running", t.id));
    const media = FakeMedia.made[0];
    expect(media.paused).toBe(true);
    const at = recordSpot("record_shelf_1")!;
    expect(roomOf(at)).toBe("muzik");
    engine.listen(at.x, at.z, 10);
    expect(player.heard()).toMatchObject({ occluded: false });
    expect(needleWait(record(7, "running", t.id))).toBe(PLAYER.needle * 1000);
    expect(needleWait(record(7, "running", t.id, 60_000))).toBe(0);
    expect(needleWait(music(7, "running", t.id))).toBe(0);
  });

  it("plays at once when the screen joins after the needle went down, and fades out when the listening is done", () => {
    const { player, clock } = setup();
    const t = playerTracks("soul")[0];
    player.activity(record(8, "running", t.id, 30_000));
    expect(FakeMedia.made[0].paused).toBe(false);
    player.activity(record(8, "done", t.id, 45_000));
    expect(player.view().playing).toBeNull();
    clock.advance(PLAYER.fadeOutSeconds * 1000 + PLAYER.releaseMs);
    expect(FakeMedia.made[0].paused).toBe(true);
  });

  it("waits exactly as long as the record move takes to drop the needle", () => {
    expect(PLAYER.needle).toBe(NEEDLE);
  });

  it("never starts a record that was cut before the needle went down", () => {
    const { player, clock } = setup();
    const t = playerTracks("blues")[0];
    player.activity(record(9, "running", t.id));
    clock.advance(PLAYER.needle * 1000 - 500);
    player.activity(record(9, "cut", t.id, PLAYER.needle * 1000 - 500));
    clock.advance(1_000);
    expect(FakeMedia.made[0].paused).toBe(true);
    clock.advance(PLAYER.fadeOutSeconds * 1000 + PLAYER.releaseMs);
    expect(FakeMedia.made[0].paused).toBe(true);
  });
});
