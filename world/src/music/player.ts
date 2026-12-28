import type { AudioEngine, Source } from "../audio/engine";
import type { Heard, Point } from "../audio/mix";
import { house } from "../house";
import type { AgentModel } from "../live/view";
import type { ActivityView } from "../protocol/ActivityView";
import { realClock, type Clock } from "./director";
import { musicUrl, trackById, type Track } from "./catalogue";
import { PLAYER } from "./rules";
import { resumeOnDrop } from "../audio/resume";
import { songAt, songsOf } from "../dance/clock";
import { DANCE, isDance } from "../dance/rules";

export function playerSpot(): Point {
  const item = house.items.find((i) => i.item === PLAYER.item);
  if (!item) return { x: 0, z: 0 };
  const [x0, y0, x1, y1] = item.box;
  return { x: (x0 + x1) / 2, z: (y0 + y1) / 2 };
}

export function studioSpot(): Point | null {
  const item = house.items.find((i) => i.item === DANCE.sound);
  if (!item) return null;
  const [x0, y0, x1, y1] = item.box;
  return { x: (x0 + x1) / 2, z: (y0 + y1) / 2 };
}

export type Cue = { track: string; wait: number; from: number; index: number };

export function danceCue(a: Pick<ActivityView, "variant" | "started_at" | "at">): Cue | null {
  const songs = songsOf(a.variant);
  if (!songs[0]?.id) return null;
  const ran = a.started_at === null ? 0 : Math.max(0, a.at - a.started_at) / 1000;
  const index = songAt(songs, ran);
  const s = songs[index];
  return { track: s.id, wait: Math.max(0, s.start - ran) * 1000, from: Math.max(0, ran - s.start), index };
}

export function recordSpot(id: string | null): Point | null {
  const item = id ? house.items.find((i) => i.id === id && i.item === PLAYER.record) : undefined;
  if (!item) return null;
  const [x0, y0, x1, y1] = item.box;
  return { x: (x0 + x1) / 2, z: (y0 + y1) / 2 };
}

export function jukeboxSpot(id: string | null): Point | null {
  const item = id ? house.items.find((i) => i.id === id && i.item === PLAYER.jukebox) : undefined;
  if (!item) return null;
  const [x0, y0, x1, y1] = item.box;
  return { x: (x0 + x1) / 2, z: (y0 + y1) / 2 };
}

export function needleWait(a: Pick<ActivityView, "item" | "started_at" | "at">): number {
  if (!recordSpot(a.item)) return 0;
  const ran = a.started_at === null ? 0 : Math.max(0, a.at - a.started_at);
  return Math.max(0, PLAYER.needle * 1000 - ran);
}

export function playedFor(a: Pick<ActivityView, "item" | "started_at" | "at">): number {
  if (a.started_at === null) return 0;
  const ran = Math.max(0, a.at - a.started_at) / 1000;
  return Math.max(0, ran - (recordSpot(a.item) ? PLAYER.needle : 0));
}

export function jobCame(agent: Pick<AgentModel, "state" | "group">): boolean {
  return (PLAYER.busy as readonly string[]).includes(agent.state) || agent.group === PLAYER.busyGroup;
}

type Playing = { activity: number; track: Track; media: HTMLAudioElement; source: Source; done: boolean; ended: () => void; unresume: () => void; cancel: () => void; record: boolean; next: (() => void) | null };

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
    if (!a || (a.activity !== PLAYER.activity && !isDance(a.activity))) return;
    const mine = this.now?.activity === a.activity_id;
    if (a.status === "running" && isDance(a.activity)) {
      if (mine) return;
      const cue = danceCue(a);
      const at = studioSpot();
      if (!cue || !at) return;
      this.stop();
      this.dance(a.activity_id, a.variant, cue, at);
      return;
    }
    if (isDance(a.activity)) {
      if (mine && a.status !== "running") this.stop();
      return;
    }
    if (a.status === "running") {
      if (mine) return;
      const track = trackById(a.variant);
      if (!track || track.genre === null) return;
      this.stop();
      const record = recordSpot(a.item);
      this.play(a.activity_id, track, record ?? jukeboxSpot(a.item) ?? this.at, needleWait(a), record !== null, playedFor(a));
      return;
    }
    if (!mine || !this.now) return;
    if (a.status === "done" && this.now.record) this.stop();
    else if (a.status === "done") this.now.done = true;
    else if (a.status === "cut" || a.status === "cancelled") this.stop();
  }

  snapshot(a: ActivityView | null): void {
    const ours = a !== null && (a.activity === PLAYER.activity || isDance(a.activity)) && a.activity_id === this.now?.activity;
    if (this.now && !this.now.done && !ours) this.stop();
    this.activity(a);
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

  private dance(activity: number, first: string | null, cue: Cue, at: Point): void {
    const track = trackById(cue.track);
    if (!track) return;
    this.play(activity, track, at, cue.wait, false, cue.from);
    const songs = songsOf(first);
    const nextSong = songs[cue.index + 1];
    if (this.now && nextSong)
      this.now.next = () => {
        const t = trackById(nextSong.id);
        if (t) this.dance(activity, first, { track: nextSong.id, wait: 0, from: 0, index: cue.index + 1 }, at);
      };
  }

  private play(activity: number, track: Track, at: Point, wait: number, record: boolean, from = 0): void {
    const media = this.make();
    media.preload = "auto";
    media.src = musicUrl(track);
    const source = this.engine.source("music", { at });
    if (from > 0) {
      const seek = () => {
        media.removeEventListener("loadedmetadata", seek);
        if (Number.isFinite(media.duration) && from >= media.duration) source.pause();
        else media.currentTime = from;
      };
      if (media.readyState >= 1) seek();
      else media.addEventListener("loadedmetadata", seek);
    }
    source.setScale(0, 0);
    source.attach(media);
    const p: Playing = { activity, track, media, source, done: false, ended: () => this.ended(p), unresume: () => undefined, cancel: () => undefined, record, next: null };
    media.addEventListener("ended", p.ended);
    p.unresume = resumeOnDrop(media, () => this.ended(p));
    source.whenRebuilt((next) => {
      if (!next) return;
      p.unresume();
      p.media.removeEventListener("ended", p.ended);
      p.media = next;
      next.addEventListener("ended", p.ended);
      p.unresume = resumeOnDrop(next, () => this.ended(p));
    });
    this.now = p;
    const start = () => {
      source.setScale(1, PLAYER.fadeInSeconds);
      void source.play()?.catch?.(() => undefined);
    };
    if (wait > 0) p.cancel = this.clock.after(start, wait);
    else start();
  }

  private ended(p: Playing): void {
    if (this.now !== p) return;
    this.release(p);
    this.now = null;
    p.next?.();
  }

  private fadeOut(p: Playing): void {
    p.cancel();
    this.fading.add(p);
    p.source.setScale(0, PLAYER.fadeOutSeconds);
    this.clock.after(() => {
      this.fading.delete(p);
      this.release(p);
    }, PLAYER.fadeOutSeconds * 1000 + PLAYER.releaseMs);
  }

  private release(p: Playing): void {
    p.cancel();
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
