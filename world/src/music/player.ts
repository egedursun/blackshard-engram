import type { AudioEngine, Source } from "../audio/engine";
import type { Heard, Point } from "../audio/mix";
import { house } from "../house";
import type { AgentModel } from "../live/view";
import type { ActivityView } from "../protocol/ActivityView";
import { realClock, type Clock } from "./director";
import { musicUrl, trackById, type Track } from "./catalogue";
import { PLAYER } from "./rules";
import { resumeOnDrop } from "../audio/resume";

export function playerSpot(): Point {
  const item = house.items.find((i) => i.item === PLAYER.item);
  if (!item) return { x: 0, z: 0 };
  const [x0, y0, x1, y1] = item.box;
  return { x: (x0 + x1) / 2, z: (y0 + y1) / 2 };
}

export function jobCame(agent: Pick<AgentModel, "state" | "group">): boolean {
  return (PLAYER.busy as readonly string[]).includes(agent.state) || agent.group === PLAYER.busyGroup;
}

type Playing = { activity: number; track: Track; media: HTMLAudioElement; source: Source; done: boolean; ended: () => void; unresume: () => void };

export type PlayerView = { playing: string | null; activity: number | null; done: boolean; fading: number };

export class MusicPlayer {
  private now: Playing | null = null;
  private fading = new Set<Playing>();

  constructor(
    private readonly engine: AudioEngine,
    private readonly make: () => HTMLAudioElement,
    private readonly at: Point = playerSpot(),
    private readonly clock: Clock = realClock,
  ) {}

  view(): PlayerView {
    return { playing: this.now?.track.id ?? null, activity: this.now?.activity ?? null, done: this.now?.done ?? false, fading: this.fading.size };
  }

  activity(a: ActivityView | null): void {
    if (!a || a.activity !== PLAYER.activity) return;
    const mine = this.now?.activity === a.activity_id;
    if (a.status === "running") {
      if (mine) return;
      const track = trackById(a.variant);
      if (!track || track.genre === null) return;
      this.stop();
      this.play(a.activity_id, track);
      return;
    }
    if (!mine || !this.now) return;
    if (a.status === "done") this.now.done = true;
    else if (a.status === "cut" || a.status === "cancelled") this.stop();
  }

  heard(): Heard | null {
    return this.now?.source.heard() ?? null;
  }

  agent(agent: Pick<AgentModel, "state" | "group">): void {
    if (this.now && jobCame(agent)) this.stop();
  }

  stop(): void {
    if (!this.now) return;
    this.fadeOut(this.now);
    this.now = null;
  }

  dispose(): void {
    if (this.now) this.release(this.now);
    for (const p of this.fading) this.release(p);
    this.fading.clear();
    this.now = null;
  }

  private play(activity: number, track: Track): void {
    const media = this.make();
    media.preload = "auto";
    media.src = musicUrl(track);
    const source = this.engine.source("music", { at: this.at });
    source.setScale(0, 0);
    source.attach(media);
    source.setScale(1, PLAYER.fadeInSeconds);
    const p: Playing = { activity, track, media, source, done: false, ended: () => this.ended(p), unresume: () => undefined };
    media.addEventListener("ended", p.ended);
    p.unresume = resumeOnDrop(media, () => this.ended(p));
    this.now = p;
    void media.play()?.catch?.(() => undefined);
  }

  private ended(p: Playing): void {
    if (this.now !== p) return;
    this.release(p);
    this.now = null;
  }

  private fadeOut(p: Playing): void {
    this.fading.add(p);
    p.source.setScale(0, PLAYER.fadeOutSeconds);
    this.clock.after(() => {
      this.fading.delete(p);
      this.release(p);
    }, PLAYER.fadeOutSeconds * 1000 + PLAYER.releaseMs);
  }

  private release(p: Playing): void {
    p.unresume();
    p.media.removeEventListener("ended", p.ended);
    p.media.pause();
    p.media.removeAttribute("src");
    p.source.dispose();
  }
}

export function startPlayer(engine: AudioEngine): MusicPlayer {
  return new MusicPlayer(engine, () => new Audio());
}
