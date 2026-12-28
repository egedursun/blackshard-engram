import { beforeEach, describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { FOCUS, MIX, MUSIC_KEY } from "../../src/audio/rules";
import { ambientTracks, musicUrl } from "../../src/music/catalogue";
import { AmbientDirector, ambientPool, duckOf, pickAmbient, type Rotation } from "../../src/music/director";
import type { DayPart } from "../../src/protocol/DayPart";
import type { Season } from "../../src/protocol/Season";
import { AMBIENT } from "../../src/music/rules";
import { FakeContext, fakeHost, type FakeGain } from "../audio/fake";
import { FakeClock, FakeMedia, flush, makeMedia } from "./fakes";

const PARTS = ["morning", "noon", "evening", "night"] as const;
const SEASONS = ["winter", "spring", "summer", "autumn"] as const;

function setup(at: { part: (typeof PARTS)[number]; season: (typeof SEASONS)[number] } = { part: "morning", season: "winter" }) {
  const fake = fakeHost();
  const engine = new AudioEngine(fake.host as unknown as AudioHost);
  engine.watch();
  engine.context();
  const clock = new FakeClock();
  let n = 0;
  const random = () => [0.1, 0.7, 0.4, 0.9, 0.2][n++ % 5];
  const director = new AmbientDirector(engine, makeMedia, at, clock, random);
  return { fake, engine, clock, director, ctx: FakeContext.made[FakeContext.made.length - 1] };
}

beforeEach(() => {
  FakeMedia.made = [];
});

describe("ambient music by time of day", () => {
  it("plays from the exact part and season when it holds enough tracks, and widens step by step when it does not", () => {
    const tracks = ambientTracks();
    for (const part of PARTS)
      for (const season of SEASONS) {
        const pool = ambientPool(tracks, { part, season });
        expect(pool.length, `${part} ${season}`).toBeGreaterThanOrEqual(AMBIENT.minPool);
        for (const t of pool) expect(t.ambient!.parts, `${part} ${season}`).toContain(part);
        for (const t of pool) expect(t.ambient!.seasons, `${part} ${season}`).toContain(season);
      }
    const made = (id: string, parts: DayPart[], seasons: Season[]) => ({ ...tracks[0], id, ambient: { parts, seasons } });
    const lone = [made("only", ["noon"], ["winter"]), ...Array.from({ length: 5 }, (_, i) => made(`noon-${i}`, ["noon"], ["summer"]))];
    const near = [...lone, ...Array.from({ length: 6 }, (_, i) => made(`morning-${i}`, ["morning"], ["winter"]))];
    const far = [...lone, made("night", ["night"], ["winter"])];
    expect(ambientPool(lone, { part: "noon", season: "winter" })).toEqual(lone);
    expect(ambientPool(near, { part: "noon", season: "winter" }).map((t) => t.id)).toEqual(near.map((t) => t.id));
    expect(ambientPool([...lone, ...Array.from({ length: 4 }, (_, i) => made(`more-${i}`, ["noon"], ["autumn"]))], { part: "noon", season: "winter" })).toHaveLength(10);
    expect(ambientPool(far, { part: "noon", season: "winter" })).toEqual(far);
  });

  it("shuffles the pool without repeating any of the last eight, across every reshuffle, in every slot", () => {
    const tracks = ambientTracks();
    let n = 0;
    const random = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const part of PARTS)
      for (const season of SEASONS) {
        const rotation: Rotation = { bag: [], recent: [] };
        const played = Array.from({ length: 200 }, () => pickAmbient(tracks, { part, season }, rotation, random)!.id);
        for (let i = 1; i < played.length; i++) expect(played.slice(Math.max(0, i - AMBIENT.recent), i), `${part} ${season} ${i}`).not.toContain(played[i]);
        expect(new Set(played.slice(0, ambientPool(tracks, { part, season }).length)).size).toBe(ambientPool(tracks, { part, season }).length);
      }
  });

  it("still rotates when the exact slot holds a single track, and plays a lone track rather than nothing", () => {
    const base = ambientTracks()[0];
    const made = (id: string, seasons: Season[]) => ({ ...base, id, ambient: { parts: ["noon"] as DayPart[], seasons } });
    const tracks = [made("only", ["winter"]), ...Array.from({ length: 11 }, (_, i) => made(`summer-${i}`, ["summer"]))];
    const rotation: Rotation = { bag: [], recent: [] };
    const played = Array.from({ length: 36 }, () => pickAmbient(tracks, { part: "noon", season: "winter" }, rotation, Math.random)!.id);
    expect(new Set(played).size).toBe(12);
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
    const alone: Rotation = { bag: [], recent: [] };
    expect([0, 1, 2].map(() => pickAmbient([base], { part: "night", season: "summer" }, alone, Math.random)?.id)).toEqual([base.id, base.id, base.id]);
  });

  it("starts softly a little after opening with a track for now, and moves to the new part of the day with a cross-fade", () => {
    const { director, clock } = setup({ part: "morning", season: "winter" });
    director.start();
    expect(director.view().playing).toBeNull();
    clock.advance(AMBIENT.firstMs);
    const first = director.view().playing!;
    expect(ambientTracks().find((t) => t.id === first)!.ambient!.parts).toContain("morning");
    const media = FakeMedia.made[0];
    expect(media.src).toBe(musicUrl({ id: first }));
    expect(media.paused).toBe(false);
    director.setCalendar({ part: "morning", season: "winter" });
    expect(director.view().playing).toBe(first);
    director.setCalendar({ part: "night", season: "winter" });
    const next = director.view().playing!;
    expect(ambientTracks().find((t) => t.id === next)!.ambient!.parts).toContain("night");
    expect(director.view().fading).toBe(1);
    expect(media.paused).toBe(false);
    clock.advance(AMBIENT.fadeOutSeconds * 1000 + AMBIENT.releaseMs);
    expect(director.view().fading).toBe(0);
    expect(media.paused).toBe(true);
    expect(media.src).toBe("");
  });

  it("waits a quiet gap after a track ends before the next, and plays one track at a time", () => {
    const { director, clock } = setup({ part: "evening", season: "autumn" });
    director.start();
    clock.advance(AMBIENT.firstMs);
    const first = FakeMedia.made[0];
    first.finish();
    expect(director.view().playing).toBeNull();
    expect(first.listening("ended")).toBe(0);
    clock.advance(AMBIENT.gapMs[0] - 1);
    expect(director.view().playing).toBeNull();
    clock.advance(AMBIENT.gapMs[1]);
    expect(director.view().playing).not.toBeNull();
    expect(FakeMedia.made.filter((m) => !m.paused)).toHaveLength(1);
  });
});

describe("ambient music ducking", () => {
  it("drops under the music player and the engram's voice and comes back after", () => {
    const { director, clock, engine } = setup();
    director.start();
    clock.advance(AMBIENT.firstMs);
    expect(director.view().duck).toBe(1);
    const player = engine.source("music", { at: { x: 2, z: 12 } });
    const song = new FakeMedia();
    player.attach(song as unknown as HTMLAudioElement);
    void song.play();
    expect(duckOf(engine)).toBe(AMBIENT.duck);
    clock.advance(AMBIENT.tickMs);
    expect(director.view().duck).toBe(AMBIENT.duck);
    song.pause();
    clock.advance(AMBIENT.tickMs);
    expect(director.view().duck).toBe(1);
    const voice = engine.source("voice");
    const speech = new FakeMedia();
    voice.attach(speech as unknown as HTMLAudioElement);
    void speech.play();
    clock.advance(AMBIENT.tickMs);
    expect(director.view().duck).toBe(AMBIENT.duck);
    speech.finish();
    clock.advance(AMBIENT.tickMs);
    expect(director.view().duck).toBe(1);
  });

  it("ramps its own level node to the duck and back, leaving the hearing gain alone", () => {
    const { director, clock, engine, ctx } = setup();
    director.start();
    clock.advance(AMBIENT.firstMs);
    const gains = ctx.gains as FakeGain[];
    const level = gains[gains.length - 2];
    const hearing = gains[gains.length - 1];
    const song = new FakeMedia();
    engine.source("music").attach(song as unknown as HTMLAudioElement);
    void song.play();
    clock.advance(AMBIENT.tickMs);
    expect(level.gain.last()).toEqual({ kind: "target", value: AMBIENT.duck, at: ctx.currentTime });
    expect(hearing.gain.value).toBe(1);
  });
});

describe("ambient music switch and background", () => {
  it("is on by default at a low level, turns off and back on from its switch, and remembers it", () => {
    const { director, clock, engine, fake } = setup();
    expect(engine.musicPrefs().ambient).toBe(true);
    expect(engine.mix().levels.ambient_music).toBe(MIX.start.ambient_music);
    expect(engine.mix().levels.ambient_music).toBeLessThan(MIX.category);
    director.start();
    clock.advance(AMBIENT.firstMs);
    const media = FakeMedia.made[0];
    engine.setMusicPrefs({ ambient: false });
    clock.advance(AMBIENT.tickMs);
    expect(director.view().playing).toBeNull();
    clock.advance(AMBIENT.fadeOutSeconds * 1000 + AMBIENT.releaseMs);
    expect(media.paused).toBe(true);
    clock.advance(AMBIENT.gapMs[1] * 2);
    expect(director.view().playing).toBeNull();
    expect(JSON.parse(fake.store.getItem(MUSIC_KEY)!).ambient).toBe(false);
    engine.setMusicPrefs({ ambient: true });
    clock.advance(AMBIENT.tickMs + AMBIENT.firstMs);
    expect(director.view().playing).not.toBeNull();
  });

  it("keeps the music buses playing while the window is in the back, and fades everything else", () => {
    const { engine, fake, ctx } = setup();
    const gains = ctx.gains as FakeGain[];
    const fade = gains[0];
    const keep = gains[2 + 9];
    fake.hide(true);
    expect(engine.audible()).toBe(false);
    expect(fade.gain.last()).toEqual({ kind: "ramp", value: FOCUS.floor, at: ctx.currentTime + FOCUS.out });
    expect(keep.gain.last()).toEqual({ kind: "ramp", value: 1, at: ctx.currentTime + FOCUS.in });
    expect(engine.audibleFor("music")).toBe(true);
    expect(engine.audibleFor("ambient_music")).toBe(true);
    expect(engine.audibleFor("footsteps")).toBe(false);
    engine.setMusicPrefs({ background: false });
    expect(keep.gain.last()).toEqual({ kind: "ramp", value: FOCUS.floor, at: ctx.currentTime + FOCUS.out });
    expect(engine.audibleFor("music")).toBe(false);
    fake.hide(false);
    expect(keep.gain.last()).toEqual({ kind: "ramp", value: 1, at: ctx.currentTime + FOCUS.in });
  });

  it("keeps a plain media element playing in the back when there is no WebAudio", () => {
    const fake = fakeHost();
    const engine = new AudioEngine({ ...fake.host, AudioContext: undefined } as unknown as AudioHost);
    engine.watch();
    const media = { volume: 1 } as HTMLMediaElement;
    engine.source("ambient_music").attach(media);
    const voice = { volume: 1 } as HTMLMediaElement;
    engine.source("voice").attach(voice);
    fake.fire("blur");
    expect(media.volume).toBeCloseTo(MIX.master * MIX.start.ambient_music!, 6);
    expect(voice.volume).toBe(0);
    engine.setMusicPrefs({ background: false });
    expect(media.volume).toBe(0);
  });

  it("retries a start the browser held back until a gesture lets it play", async () => {
    const { director, clock } = setup();
    director.start();
    clock.advance(AMBIENT.firstMs - 1);
    const original = FakeMedia.prototype.play;
    FakeMedia.prototype.play = function (this: FakeMedia) {
      this.plays += 1;
      return Promise.reject(new Error("NotAllowedError"));
    };
    clock.advance(1);
    await flush();
    const media = FakeMedia.made[0];
    expect(media.paused).toBe(true);
    FakeMedia.prototype.play = original;
    clock.advance(AMBIENT.tickMs);
    await flush();
    expect(media.paused).toBe(false);
    expect(media.plays).toBe(2);
  });
});
