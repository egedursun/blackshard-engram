import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioEngine } from "../../src/audio/engine";
import { GAME_CUE_GAIN, playGameCues, playTurn, preloadGameCues } from "../../src/panel/games/cue-sound";
import { GAME_CUE_SOUNDS, type GameCue } from "../../src/panel/games/cues";
import type { GameStore, Turn } from "../../src/panel/games/store";
import type { GameView } from "../../src/protocol";
import { useCatalogue } from "../../src/panel/games/skill3d/sound";
import { gameSounds } from "../../src/panel/index";
import { sounds } from "../../src/panel/sound";
import * as catalogue from "../../src/sfx/catalogue";

function fakeEngine() {
  const started: string[] = [];
  const buses: string[] = [];
  const scales: number[] = [];
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = {
    decodeAudioData: async (b: ArrayBuffer) => ({ duration: 0.4, id: new TextDecoder().decode(b) }) as unknown as AudioBuffer,
    createBufferSource: () => {
      const n = { ...node(), buffer: null as unknown as { id: string } | null, loop: false, playbackRate: { value: 1 }, onended: null, start: () => started.push(n.buffer!.id), stop() {} };
      return n;
    },
  };
  const engine = {
    context: () => ctx,
    resume() {},
    source: (category: string) => {
      buses.push(category);
      return { input: () => node(), setScale: (v: number) => scales.push(v), dispose() {} };
    },
  } as unknown as AudioEngine;
  return { engine, started, buses, scales };
}

const settle = () => new Promise((ok) => setTimeout(ok, 0));

afterEach(() => {
  useCatalogue(null);
  sounds.enabled = true;
  vi.unstubAllGlobals();
});

describe("board game sounds", () => {
  it("ships every cue's sound in the sound effect bank, on the everyday-life slider", () => {
    for (const [cue, id] of Object.entries(GAME_CUE_SOUNDS)) {
      const s = catalogue.soundById(id);
      expect(s, `${cue} → ${id}`).not.toBeNull();
      expect(s!.category, id).toBe("life");
      expect(s!.loop, id).toBe(false);
      expect(GAME_CUE_GAIN[cue as GameCue], cue).toBeGreaterThan(0);
    }
  });

  it("loads the cues once a game is on, then plays each moment's sounds through the world mix", async () => {
    const f = fakeEngine();
    const fetched: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      fetched.push(url);
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode(url.split("/").pop()!.replace(".opus", "")).buffer };
    }));
    useCatalogue(catalogue, () => f.engine);
    preloadGameCues();
    await settle();
    await settle();
    expect(new Set(fetched)).toEqual(new Set(Object.values(GAME_CUE_SOUNDS).map((id) => `/sfx/${id}.opus`)));
    expect(playGameCues(["capture", "check", "capture"])).toEqual(["capture", "check"]);
    expect(f.started).toEqual(["piece-capture", "piece-check"]);
    expect(f.buses).toEqual(["life", "life"]);
    expect(f.scales[0]).toBeCloseTo(GAME_CUE_GAIN.capture * catalogue.trimOf("piece-capture"));
    sounds.enabled = false;
    expect(playGameCues(["win"])).toEqual([]);
  });

  it("primes the sounds when the first game arrives and plays each change's cues, worked out lazily", async () => {
    const listeners: (() => void)[] = [];
    const turnFns: Turn[] = [];
    let game: unknown = null;
    const store = {
      subscribe: (fn: () => void) => (listeners.push(fn), () => undefined),
      get: () => ({ pane: { game } }),
      onTurn: (fn: Turn) => (turnFns.push(fn), () => undefined),
    } as unknown as GameStore;
    const m = { preloadGameCues: vi.fn(), playTurn: vi.fn() };
    const load = vi.fn(async () => m as unknown as typeof import("../../src/panel/games/cue-sound"));
    gameSounds(store, load);
    listeners.forEach((fn) => fn());
    expect(load).not.toHaveBeenCalled();
    game = { game_id: 1 };
    listeners.forEach((fn) => fn());
    listeners.forEach((fn) => fn());
    await settle();
    expect(m.preloadGameCues).toHaveBeenCalledTimes(1);
    const before = { game_id: 1 } as GameView;
    const after = { game_id: 1, draw: { by: "engram", ply: 2 } } as unknown as GameView;
    turnFns.forEach((fn) => fn(before, after));
    await settle();
    expect(m.playTurn).toHaveBeenCalledWith(before, after);
  });

  it("plays a change's cues from the lazily loaded module, and nothing for a change with none", () => {
    const f = fakeEngine();
    useCatalogue(catalogue, () => f.engine);
    const base = { game_id: 1, draw: null, outcome: null, chess: null, dama: null, tavla: null, go: null } as unknown as GameView;
    expect(playTurn(base, { ...base, draw: { by: "engram", ply: 2 } })).toEqual(["draw"]);
    expect(playTurn(base, base)).toEqual([]);
  });
});
