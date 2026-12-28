import type { AudioEngine } from "../audio/engine";
import { pollPack, type Poll } from "../audio/pack";
import { calendarIn } from "../live/calendar";
import type { AgentModel } from "../live/view";
import type { ServerEnvelope } from "../protocol";
import { AmbientDirector, type Moment } from "./director";
import { MusicPlayer } from "./player";
import { KaraokePlayer } from "../karaoke/player";

export type Music = {
  ambient: AmbientDirector;
  player: MusicPlayer;
  karaoke: KaraokePlayer;
  take(batch: readonly ServerEnvelope[]): void;
  agent(agent: Pick<AgentModel, "state" | "group">): void;
  dispose(): void;
};

export function startMusic(engine: AudioEngine, at: Moment, poll: Poll = pollPack): Music {
  const ambient = new AmbientDirector(engine, () => new Audio(), at);
  const player = new MusicPlayer(engine, () => new Audio());
  const karaoke = new KaraokePlayer(engine, () => new Audio());
  let ready = false;
  const stop = poll((percent) => {
    ready = percent === null;
    if (ready) ambient.start();
  });
  return {
    ambient,
    player,
    karaoke,
    take(batch) {
      for (const env of batch) {
        const c = calendarIn(env);
        if (c) ambient.setCalendar(c);
        const e = env.event;
        if (e.type === "activity_state") karaoke.activity(e);
        else if (e.type === "snapshot") karaoke.snapshot(e.activity);
        if (!ready) continue;
        if (e.type === "activity_state") player.activity(e);
        else if (e.type === "snapshot") player.snapshot(e.activity);
      }
    },
    agent(agent) {
      player.agent(agent);
    },
    dispose() {
      stop();
      ambient.dispose();
      player.dispose();
      karaoke.dispose();
    },
  };
}
