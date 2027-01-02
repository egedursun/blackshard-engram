import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine, type AudioEngine as Engine, type AudioHost, type SourceOptions } from "../../src/audio/engine";
import { AmbientDirector, duckOf } from "../../src/music/director";
import { sounds } from "../../src/panel/sound";
import { GAME_CUE_SOUNDS, type GameCue } from "../../src/panel/games/cues";
import { playGameCues } from "../../src/panel/games/cue-sound";
import { AIM_CUES, cue, cueDart } from "../../src/panel/games/aim/sounds";
import { BOWL_SOUNDS } from "../../src/panel/games/bowling/rules";
import { CONTACT, SOUNDS as POOL_SOUNDS, contactGain, voiceGate } from "../../src/panel/games/pool/rules";
import { TICK } from "../../src/panel/games/skill3d/rules";
import { playCue, useCatalogue } from "../../src/panel/games/skill3d/sound";
import { meterTicker } from "../../src/panel/games/skill3d/tick";
import local from "../../src/panel/games/skill3d/sounds.json";
import * as catalogue from "../../src/sfx/catalogue";
import type { DartView } from "../../src/protocol";
import { fakeHost } from "../audio/fake";
import { FakeClock, FakeMedia, makeMedia } from "../music/fakes";

const EVENTS: Record<string, string[]> = {
  "pool cue strike": POOL_SOUNDS.strike,
  "pool ball on ball": POOL_SOUNDS.clack,
  "pool cushion": POOL_SOUNDS.cushion,
  "pool pocket": POOL_SOUNDS.pocket,
  "bowling roll": BOWL_SOUNDS.roll,
  "bowling pins": [...BOWL_SOUNDS.crash, ...BOWL_SOUNDS.clatter],
  "bowling pinsetter": BOWL_SOUNDS.sweep,
  "darts throw": [AIM_CUES.throw.id],
  "darts board hit": [AIM_CUES.dart.id],
  "darts bull": [AIM_CUES.bull.id],
  "archery draw": [AIM_CUES.draw.id],
  "archery release": [AIM_CUES.loose.id],
  "archery impact": [AIM_CUES.hit.id],
  "beer pong throw": [AIM_CUES.throw.id],
  "beer pong rim": [AIM_CUES.rim.id],
  "beer pong table bounce": [AIM_CUES.bounce.id],
  "beer pong floor bounce": [AIM_CUES.floor.id],
  "beer pong splash": [AIM_CUES.splash.id],
  "beer pong sip": [AIM_CUES.sip.id],
  "beer pong cup set down": [AIM_CUES.cupSet.id],
  "board move": [GAME_CUE_SOUNDS.move],
  "board capture": [GAME_CUE_SOUNDS.capture],
  "board check": [GAME_CUE_SOUNDS.check],
  "board dice": [GAME_CUE_SOUNDS.dice],
  "board hit": [GAME_CUE_SOUNDS.hit],
  "game won": [GAME_CUE_SOUNDS.win],
  "game lost": [GAME_CUE_SOUNDS.loss],
  "power meter tick": [TICK.id],
};

const known = (id: string) => (local as { id: string }[]).some((s) => s.id === id) || catalogue.soundById(id) !== null;

function recordingEngine() {
  const started: string[] = [];
  const options: SourceOptions[] = [];
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = {
    decodeAudioData: async (bytes: ArrayBuffer) => ({ duration: 0.3, id: new TextDecoder().decode(bytes) }) as unknown as AudioBuffer,
    createBufferSource: () => {
      const n = { ...node(), buffer: null as unknown as { id: string } | null, loop: false, playbackRate: { value: 1 }, onended: null, start: () => started.push(n.buffer!.id), stop() {} };
      return n;
    },
    createStereoPanner: () => ({ ...node(), pan: { value: 0 } }),
  };
  const engine = {
    context: () => ctx,
    resume() {},
    source: (_c: string, o: SourceOptions) => (options.push(o), { input: () => node(), setScale() {}, dispose() {} }),
  } as unknown as Engine;
  return { engine, started, options };
}

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((ok) => setTimeout(ok, 0));
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url.split("/").pop()!.replace(".opus", "")).buffer })),
  );
});

afterEach(() => {
  useCatalogue(catalogue);
  sounds.enabled = true;
  vi.unstubAllGlobals();
});

describe("every user-vs-engram game event has its sound", () => {
  it("maps each event to a sound that ships in the game sounds or the sound effect bank", () => {
    for (const [event, ids] of Object.entries(EVENTS)) {
      expect(ids.length, event).toBeGreaterThan(0);
      for (const id of ids) expect(known(id), `${event}: ${id}`).toBe(true);
    }
    for (const c of Object.keys(GAME_CUE_SOUNDS) as GameCue[]) expect(known(GAME_CUE_SOUNDS[c]), c).toBe(true);
  });

  it("calls the sound engine for each event, as a flat screen sound the camera's zoom cannot fade", async () => {
    const r = recordingEngine();
    useCatalogue(catalogue, () => r.engine);
    const ids = [...new Set(Object.values(EVENTS).flat())];
    for (const id of ids) playCue(id);
    await settle();
    expect(new Set(r.started)).toEqual(new Set(ids));
    expect(r.options.every((o) => o.flat === true)).toBe(true);
    r.started.length = 0;
    const dart = (ring: string) => ({ ring }) as DartView;
    cueDart(dart("bull"));
    cueDart(dart("single"));
    cue("throw");
    playGameCues(["move", "check", "win"]);
    expect(r.started).toEqual([AIM_CUES.dart.id, AIM_CUES.bull.id, AIM_CUES.dart.id, AIM_CUES.throw.id, GAME_CUE_SOUNDS.move, GAME_CUE_SOUNDS.check, GAME_CUE_SOUNDS.win]);
  });

  it("ticks the power meter once per step it climbs, never once per frame, and starts again after a shot", () => {
    const played: number[] = [];
    const tick = meterTicker((rate) => played.push(rate));
    for (let f = 0; f <= 120; f++) tick(Math.min(1, f / 100));
    expect(played).toHaveLength(TICK.steps);
    for (let i = 1; i < played.length; i++) expect(played[i]).toBeGreaterThan(played[i - 1]);
    for (let f = 0; f < 60; f++) tick(1);
    expect(played).toHaveLength(TICK.steps);
    tick(0);
    tick(0.15);
    expect(played).toHaveLength(TICK.steps + 1);
  });

  it("scales a pool contact by how hard the balls meet", () => {
    expect(contactGain(0.05)).toBeLessThan(contactGain(0.5));
    expect(contactGain(0.5)).toBeLessThan(contactGain(2));
    expect(contactGain(10)).toBe(1);
  });

  it("lets a break's simultaneous contacts through as a few voices, not a burst of identical clicks", () => {
    const gate = voiceGate();
    const burst = Array.from({ length: 20 }, (_, i) => gate(0.5 + i * 0.002)).filter(Boolean);
    expect(burst).toHaveLength(CONTACT.voices);
    expect(gate(0.5 + CONTACT.window + 0.05)).toBe(true);
    expect(gate(0.1)).toBe(true);
  });
});

describe("music during a game", () => {
  it("keeps the ambient track playing, unducked and at the same level, through a game and however far the camera zooms out", async () => {
    FakeMedia.made = [];
    const fake = fakeHost();
    const engine = new AudioEngine(fake.host as unknown as AudioHost);
    engine.watch();
    engine.context();
    const clock = new FakeClock();
    const director = new AmbientDirector(engine, makeMedia, { part: "noon", season: "winter" }, clock, () => 0.3);
    director.start();
    clock.advance(10_000);
    const playing = director.view().playing;
    expect(playing).not.toBeNull();
    const before = director.view().duck;
    const cues = ["life", "machines"].map((c) => engine.source(c as "life", { flat: true }));
    engine.listen(30, 30, 120);
    for (let i = 0; i < 20; i++) {
      clock.advance(500);
      director.tick();
    }
    expect(director.view().playing).toBe(playing);
    expect(director.view().duck).toBe(before);
    expect(duckOf(engine)).toBe(1);
    for (const s of cues) expect(s.heard().gain).toBe(1);
    expect(engine.source("ambient_music", { flat: true }).heard().gain).toBe(1);
    expect(engine.source("ambient_music").heard().gain).toBeLessThan(0.5);
    director.dispose();
  });
});
