import { describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { MusicPack, packState } from "../../src/audio/pack";
import { PACK } from "../../src/audio/rules";
import { startMusic } from "../../src/music/start";
import { musicPath } from "../../vite.config";
import { fakeHost } from "../audio/fake";
import { flush } from "./fakes";

function held(answers: (unknown | Error)[]) {
  const timers: (() => void)[] = [];
  let asked = 0;
  const pack = new MusicPack(
    () => {
      asked += 1;
      const a = answers.shift() ?? null;
      return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    },
    (run) => void timers.push(run),
  );
  return { pack, timers, asked: () => asked };
}

describe("the music pack state", () => {
  it("is ready on any answer but an explicit not-ready one, so vite and the plain web server stay as they are", () => {
    expect(packState({ ready: false, percent: 42 })).toEqual({ ready: false, percent: 42 });
    for (const other of [null, { ready: true }, "<!doctype html>", { ready: false }, 404]) expect(packState(other)).toEqual({ ready: true, percent: null });
    expect(musicPath(PACK.route)).toBeNull();
  });

  it("asks again while the music downloads, keeps waiting quietly when the server is out of reach, and stops once ready", async () => {
    const { pack, timers, asked } = held([{ ready: false, percent: 0 }, new Error("offline"), { ready: false, percent: 60 }, { ready: true }]);
    const seen: number[] = [];
    pack.subscribe(() => seen.push(pack.view().percent ?? 100));
    expect(pack.ready()).toBe(false);
    pack.start();
    pack.start();
    for (let i = 0; i < 4; i++) {
      await flush();
      timers.shift()?.();
    }
    await flush();
    expect(pack.ready()).toBe(true);
    expect(seen).toEqual([0, 60, 100]);
    expect(asked()).toBe(4);
    expect(timers).toEqual([]);
  });

  it("keeps the ambient score and the music player silent until the music is in", async () => {
    const fake = fakeHost();
    const engine = new AudioEngine(fake.host as unknown as AudioHost);
    const { pack, timers } = held([{ ready: false, percent: 10 }, { ready: true }]);
    pack.start();
    await flush();
    const music = startMusic(engine, { part: "morning", season: "winter" }, pack);
    expect(music.ambient.view().waiting).toBe(false);
    music.take([{ seq: 1, server_time: 0, event: { type: "activity_state", activity: "music", activity_id: 7, status: "running", variant: "pop-amarent-shine" } } as never]);
    expect(music.player.view().playing).toBeNull();
    timers.shift()?.();
    await flush();
    expect(music.ambient.view().waiting).toBe(true);
    music.dispose();
  });
});
