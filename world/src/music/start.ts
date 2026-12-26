import type { AudioEngine } from "../audio/engine";
import { musicPack, type MusicPack } from "../audio/pack";
import { calendarIn } from "../live/calendar";
import type { AgentModel } from "../live/view";
import type { ServerEnvelope } from "../protocol";
import { AmbientDirector, type Moment } from "./director";
import { MusicPlayer } from "./player";

export type Music = {
  ambient: AmbientDirector;
  player: MusicPlayer;
  take(batch: readonly ServerEnvelope[]): void;
  agent(agent: Pick<AgentModel, "state" | "group">): void;
  dispose(): void;
};

export function startMusic(engine: AudioEngine, at: Moment, pack: MusicPack = musicPack()): Music {
  const ambient = new AmbientDirector(engine, () => new Audio(), at);
  const player = new MusicPlayer(engine, () => new Audio());
  const begin = () => {
    if (pack.ready()) ambient.start();
  };
  const unsubscribe = pack.subscribe(begin);
  begin();
  return {
    ambient,
    player,
    take(batch) {
      for (const env of batch) {
        const c = calendarIn(env);
        if (c) ambient.setCalendar(c);
        const e = env.event;
        if (!pack.ready()) continue;
        if (e.type === "activity_state") player.activity(e);
        else if (e.type === "snapshot") player.activity(e.activity);
      }
    },
    agent(agent) {
      player.agent(agent);
    },
    dispose() {
      unsubscribe();
      ambient.dispose();
      player.dispose();
    },
  };
}
