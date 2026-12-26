import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioEngine } from "../../src/audio/engine";
import { sounds } from "../../src/panel/sound";
import { loopCue, playCue, preloadCues, soundsLive, useCatalogue } from "../../src/panel/games/skill3d/sound";

function fakeEngine() {
  const started: { rate: number; loop: boolean }[] = [];
  const scales: number[] = [];
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = {
    decodeAudioData: async () => ({ duration: 0.4 }) as AudioBuffer,
    createBufferSource: () => {
      const n = { ...node(), buffer: null, loop: false, playbackRate: { value: 1 }, onended: null, start: () => started.push({ rate: n.playbackRate.value, loop: n.loop }), stop() {} };
      return n;
    },
    createStereoPanner: () => ({ ...node(), pan: { value: 0 } }),
  };
  const engine = {
    context: () => ctx,
    resume() {},
    source: () => ({ input: () => node(), setScale: (v: number) => scales.push(v), dispose() {} }),
  } as unknown as AudioEngine;
  return { engine, started, scales };
}

const catalogue = {
  soundById: (id: string) => (id === "pool-clack" ? { id, category: "life" } : null),
  sfxUrl: (s: { id: string }) => `/sfx/${s.id}.opus`,
  trimOf: () => 0.5,
};

const settle = () => new Promise((ok) => setTimeout(ok, 0));

afterEach(() => {
  useCatalogue(null);
  sounds.enabled = true;
  vi.unstubAllGlobals();
});

describe("the skill game sound resolver", () => {
  it("does nothing while the sound library is absent", () => {
    useCatalogue(null);
    expect(soundsLive()).toBe(false);
    expect(playCue("pool-clack")).toBe(false);
    expect(loopCue("pool-clack")).toBeNull();
  });

  it("plays a known cue through the world mix once it is loaded, and respects the sound setting", async () => {
    const f = fakeEngine();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    useCatalogue(catalogue, () => f.engine);
    expect(playCue("pool-clack")).toBe(false);
    preloadCues(["pool-clack", "unknown-cue"]);
    await settle();
    await settle();
    expect(playCue("pool-clack", { gain: 0.8, rate: 1.1 })).toBe(true);
    expect(f.started).toEqual([{ rate: 1.1, loop: false }]);
    expect(f.scales[0]).toBeCloseTo(0.4);
    expect(playCue("unknown-cue")).toBe(false);
    const loop = loopCue("pool-clack", { gain: 0.5 });
    expect(loop).not.toBeNull();
    expect(f.started[1].loop).toBe(true);
    sounds.enabled = false;
    expect(playCue("pool-clack")).toBe(false);
  });
});
