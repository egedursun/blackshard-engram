import { describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { packOf, percentOf, pollPack, type PackState, type Poll } from "../../src/audio/pack";
import { PACK } from "../../src/audio/rules";
import { startMusic } from "../../src/music/start";
import { musicPath } from "../../vite.config";
import { fakeHost } from "../audio/fake";
import { flush } from "./fakes";

describe("the music pack state", () => {
  it("is ready on any answer but an explicit not-ready one, so vite and the plain web server stay as they are", () => {
    expect(percentOf({ ready: false, percent: 42 })).toBe(42);
    for (const other of [null, { ready: true, percent: 100 }, "<!doctype html>", { ready: false }, 404]) expect(percentOf(other)).toBeNull();
    expect(musicPath(PACK.route)).toBeNull();
    expect(packOf({ ready: false, percent: 42, bytes: 193_000_000, total: 460_000_000 })).toEqual({ percent: 42, bytes: 193_000_000, total: 460_000_000 });
    expect(packOf({ ready: false, percent: 42 })).toEqual({ percent: 42, bytes: null, total: null });
  });

  it("asks again while the music downloads, keeps waiting quietly when the server is out of reach, and stops once ready", async () => {
    const answers: unknown[] = [{ ready: false, percent: 0 }, new Error("offline"), { ready: false, percent: 60 }, { ready: true, percent: 100 }];
    const timers: (() => void)[] = [];
    const seen: (number | null)[] = [];
    pollPack(
      (p) => seen.push(p?.percent ?? null),
      () => {
        const a = answers.shift();
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
      },
      (run) => void timers.push(run),
    );
    for (let i = 0; i < 4; i++) {
      await flush();
      timers.shift()?.();
    }
    await flush();
    expect(seen).toEqual([0, 60, null]);
    expect(answers).toEqual([]);
    expect(timers).toEqual([]);
  });

  it("keeps the ambient score and the music player silent until the music is in", async () => {
    const engine = new AudioEngine(fakeHost().host as unknown as AudioHost);
    let report: (state: PackState | null) => void = () => undefined;
    let stopped = false;
    const poll: Poll = (on) => {
      report = on;
      on({ percent: 10, bytes: null, total: null });
      return () => void (stopped = true);
    };
    const music = startMusic(engine, { part: "morning", season: "winter" }, poll);
    expect(music.ambient.view().waiting).toBe(false);
    music.take([{ seq: 1, server_time: 0, event: { type: "activity_state", activity: "listen_music", activity_id: 7, status: "running", variant: "pop-amarent-shine" } } as never]);
    expect(music.player.view().playing).toBeNull();
    report(null);
    await flush();
    expect(music.ambient.view().waiting).toBe(true);
    music.dispose();
    expect(stopped).toBe(true);
  });
});
