import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUDIO_DEVICE_EVENT, AudioEngine, type AudioHost } from "../../src/audio/engine";
import { roomOf } from "../../src/audio/rooms";
import { RESUME } from "../../src/audio/rules";
import { MusicPlayer, playerSpot } from "../../src/music/player";
import { playerTracks } from "../../src/music/catalogue";
import type { ActivityView } from "../../src/protocol";
import { SFX_CATALOGUE } from "../../src/sfx/catalogue";
import { Player } from "../../src/sfx/director";
import { FakeContext, MemoryStore } from "./fake";
import { FakeClock, FakeMedia, flush, makeMedia } from "../music/fakes";
import { SfxContext, fakeBank } from "../sfx/fake";

class DeviceContext extends SfxContext {
  static routed = new WeakSet<object>();
  closed = false;
  constructor() {
    super();
    this.state = "running";
  }
  addEventListener() {}
  removeEventListener() {}
  close() {
    this.closed = true;
    this.state = "closed";
    return Promise.resolve();
  }
  createMediaElementSource(media?: object) {
    if (media && DeviceContext.routed.has(media)) throw new Error("InvalidStateError");
    if (media) DeviceContext.routed.add(media);
    return super.createMediaElementSource();
  }
}

function song(): ActivityView {
  return { activity_id: 9, activity: "listen_music", variant: playerTracks("jazz")[0].id, leisure: true, animation: "listen_music", status: "running", item: "music_player_1", stops: [], forced: false, engine: false, source: "chat", started_at: 0, ends_at: null, gained: null, at: 0 };
}

async function rig() {
  const win = new EventTarget();
  const devices = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState, defaultView: win, hasFocus: () => true });
  const host = { AudioContext: DeviceContext, localStorage: new MemoryStore(), document: doc, navigator: { mediaDevices: devices }, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win) };
  const engine = new AudioEngine(host as unknown as AudioHost);
  engine.useRooms(roomOf);
  const stop = engine.watch();
  const first = engine.context() as unknown as DeviceContext;
  const player = new MusicPlayer(engine, makeMedia, playerSpot(), new FakeClock());
  player.activity(song());
  const media = FakeMedia.made[0];
  media.readyState = 1;
  media.currentTime = 42;
  const bank = fakeBank();
  const sfx = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), () => 0.5);
  const bed = SFX_CATALOGUE.sounds.find((s) => s.loop)!.id;
  await bank.load(bed);
  const loop = sfx.loop(bed, null, 0.3, 0.1);
  const moved = () => win.dispatchEvent(new CustomEvent(AUDIO_DEVICE_EVENT, { detail: { devices: 3, default: 71 } }));
  return { engine, stop, first, player, media, loop, moved, devices, latest: () => FakeContext.made[FakeContext.made.length - 1] as unknown as DeviceContext };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeMedia.made = [];
});

afterEach(() => vi.useRealTimers());

describe("an output device change", () => {
  it("rebuilds the audio context once the changes settle, keeping the music at its place and the loops playing", async () => {
    const r = await rig();
    expect(r.first.sources).toHaveLength(1);
    expect(r.loop.live()).toBe(true);
    const made = FakeContext.made.length;
    r.moved();
    vi.advanceTimersByTime(RESUME.deviceMs / 2);
    r.moved();
    vi.advanceTimersByTime(RESUME.deviceMs - 1);
    expect(FakeContext.made).toHaveLength(made);
    vi.advanceTimersByTime(1);
    expect(FakeContext.made).toHaveLength(made + 1);
    const now = r.latest();
    expect(r.first.closed).toBe(true);
    expect(now.state).toBe("running");
    expect(r.media.paused).toBe(true);
    const next = FakeMedia.made[1];
    expect(next.src).toBe(r.media.src);
    expect(next.currentTime).toBe(42);
    expect(next.paused).toBe(false);
    expect(r.player.view().playing).toBe(playerTracks("jazz")[0].id);
    expect(r.first.sources[0].stopped).toBe(true);
    expect(now.sources).toHaveLength(1);
    expect(now.sources[0].loop).toBe(true);
    expect(now.sources[0].started).not.toBeNull();
    expect(r.loop.live()).toBe(true);
    expect(r.engine.report("check").rebuilds).toBe(1);
    await flush();
  });

  it("follows the browser's own device change event too, and stops listening once unwatched", async () => {
    const r = await rig();
    const made = FakeContext.made.length;
    r.devices.dispatchEvent(new Event("devicechange"));
    vi.advanceTimersByTime(RESUME.deviceMs);
    expect(FakeContext.made).toHaveLength(made + 1);
    r.stop();
    r.moved();
    vi.advanceTimersByTime(RESUME.deviceMs * 2);
    expect(FakeContext.made).toHaveLength(made + 1);
  });
});
