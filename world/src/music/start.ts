import type { AudioEngine } from "../audio/engine";
import { calendarIn } from "../live/calendar";
import type { ServerEnvelope } from "../protocol";
import { AmbientDirector, type Moment } from "./director";

export type Music = { ambient: AmbientDirector; take(batch: readonly ServerEnvelope[]): void; dispose(): void };

export function startMusic(engine: AudioEngine, at: Moment): Music {
  const ambient = new AmbientDirector(engine, () => new Audio(), at);
  ambient.start();
  return {
    ambient,
    take(batch) {
      for (const env of batch) {
        const c = calendarIn(env);
        if (c) ambient.setCalendar(c);
      }
    },
    dispose() {
      ambient.dispose();
    },
  };
}
