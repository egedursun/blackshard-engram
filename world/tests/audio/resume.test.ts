import { beforeEach, describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { resumeOnDrop } from "../../src/audio/resume";
import { MEDIA } from "../../src/audio/rules";
import { playerTracks } from "../../src/music/catalogue";
import { MusicPlayer, playerSpot } from "../../src/music/player";
import { Voice } from "../../src/panel/voice";
import type { ActivityView, MessageView } from "../../src/protocol";
import { fakeHost } from "./fake";
import { FakeClock, FakeMedia, makeMedia } from "../music/fakes";

function engine(): AudioEngine {
  const e = new AudioEngine(fakeHost().host as unknown as AudioHost);
  e.context();
  return e;
}

beforeEach(() => {
  FakeMedia.made = [];
});

describe("media that loses the network mid-play", () => {
  it("loads again and goes on from where it was, a bounded number of times, then gives up as a drop", () => {
    const media = new FakeMedia();
    const gave: boolean[] = [];
    resumeOnDrop(media as unknown as HTMLMediaElement, (dropped) => gave.push(dropped));
    for (let i = 0; i < MEDIA.resumes; i++) {
      media.currentTime = 12.5 + i;
      media.drop();
      expect(media.loads).toBe(i + 1);
      media.emit("loadedmetadata");
      expect(media.currentTime).toBe(12.5 + i);
      expect(media.paused).toBe(false);
    }
    media.drop();
    expect(media.loads).toBe(MEDIA.resumes);
    expect(gave).toEqual([true]);
  });

  it("gives up at once on a file that is broken rather than cut off", () => {
    const media = new FakeMedia();
    const gave: boolean[] = [];
    resumeOnDrop(media as unknown as HTMLMediaElement, (dropped) => gave.push(dropped));
    media.drop(4);
    expect(media.loads).toBe(0);
    expect(gave).toEqual([false]);
  });

  it("keeps the salon track playing through a short drop and lets it go once it cannot come back", () => {
    const player = new MusicPlayer(engine(), makeMedia, playerSpot(), new FakeClock());
    const track = playerTracks("jazz")[0];
    const running: ActivityView = { activity_id: 1, activity: "listen_music", variant: track.id, leisure: true, animation: "listen_music", status: "running", item: "music_player_1", stops: [], forced: false, engine: false, source: "chat", started_at: 0, ends_at: null, gained: null, at: 0 };
    player.activity(running);
    const media = FakeMedia.made[0];
    media.currentTime = 40;
    media.drop();
    media.emit("loadedmetadata");
    expect(media.currentTime).toBe(40);
    expect(player.view().playing).toBe(track.id);
    for (let i = 0; i < MEDIA.resumes; i++) media.drop();
    expect(player.view().playing).toBeNull();
    expect(media.listening("error")).toBe(0);
  });

  it("tells why a spoken answer stopped halfway when the connection could not come back", async () => {
    const api = {
      voice: async () => ({ ready: true, code: null }),
      preferences: async () => ({ auto_speak: false }),
      changePreferences: async () => ({}),
      speech: async (id: number) => ({ message_id: id, duration_ms: 4_000 }),
      speechPlay: async () => ({ talking: true, start: 0, until: 0 }),
      voiceStop: async () => ({ talking: false, start: null, until: null }),
    };
    const e = engine();
    const voice = new Voice(api as never, makeMedia, () => e);
    const m = { message_id: 3, role: "agent", status: "done", text: "Merhaba" } as MessageView;
    await voice.speak(m);
    const media = FakeMedia.made[0];
    for (let i = 0; i <= MEDIA.resumes; i++) media.drop();
    expect(voice.broke).toBe(true);
    expect(voice.error?.tr).toContain("Bağlantı koptuğu için ses yarıda kaldı");
    expect(voice.error?.en).toContain("the connection dropped");
  });
});
