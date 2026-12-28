import type { AudioEngine, Source } from "../audio/engine";
import type { Point } from "../audio/mix";
import { resumeOnDrop } from "../audio/resume";
import { house } from "../house";
import type { ActivityView } from "../protocol/ActivityView";
import type { KaraokeView } from "../protocol/KaraokeView";
import { fetchKaraoke, setKaraoke, songUrl } from "./now";

export type Clock = { after(run: () => void, ms: number): () => void };

export const realClock: Clock = {
  after: (run, ms) => {
    const h = setTimeout(run, ms);
    return () => clearTimeout(h);
  },
};

export const KARAOKE = { activity: "karaoke", stage: "karaoke_stage", fadeInSeconds: 0.4, fadeOutSeconds: 1.6, releaseMs: 250 };

export function stageSpot(): Point {
  const item = house.items.find((i) => i.item === KARAOKE.stage);
  if (!item) return { x: 0, z: 0 };
  const [x0, y0, x1, y1] = item.box;
  return { x: (x0 + x1) / 2, z: (y0 + y1) / 2 };
}

export function songFrom(a: Pick<ActivityView, "started_at" | "at">, leadMs: number): number {
  if (a.started_at === null) return -leadMs / 1000;
  return (a.at - a.started_at - leadMs) / 1000;
}

type Playing = { activity: number; song: string; media: HTMLAudioElement | null; source: Source | null; cancel: () => void; unresume: () => void; ended: () => void };

export type KaraokeState = { activity: number | null; song: string | null; sounding: boolean };

export class KaraokePlayer {
  private now: Playing | null = null;

  constructor(
    private readonly engine: AudioEngine | null,
    private readonly make: () => HTMLAudioElement,
    private readonly fetcher: (id: string) => Promise<KaraokeView | null> = (id) => fetchKaraoke(id),
    private readonly at: Point = stageSpot(),
    private readonly clock: Clock = realClock,
  ) {}

  view(): KaraokeState {
    return { activity: this.now?.activity ?? null, song: this.now?.song ?? null, sounding: !!this.now?.media };
  }

  activity(a: ActivityView | null): void {
    if (!a || a.activity !== KARAOKE.activity) return;
    const mine = this.now?.activity === a.activity_id;
    if (a.status === "running" && a.variant) {
      if (mine) return;
      this.stop();
      this.begin(a, a.variant);
      return;
    }
    if (mine && a.status !== "running" && a.status !== "planned" && a.status !== "walking") this.stop();
  }

  snapshot(a: ActivityView | null): void {
    const ours = a !== null && a.activity === KARAOKE.activity && a.activity_id === this.now?.activity;
    if (this.now && !ours) this.stop();
    this.activity(a);
  }

  stop(): void {
    const p = this.now;
    if (!p) return;
    this.now = null;
    if (!this.engine) setKaraoke(null);
    p.cancel();
    if (!p.source || !p.media) return;
    p.source.setScale(0, KARAOKE.fadeOutSeconds);
    this.clock.after(() => this.release(p), KARAOKE.fadeOutSeconds * 1000 + KARAOKE.releaseMs);
  }

  dispose(): void {
    if (this.now) this.release(this.now);
    this.now = null;
    if (!this.engine) setKaraoke(null);
  }

  private begin(a: ActivityView, song: string): void {
    const p: Playing = { activity: a.activity_id, song, media: null, source: null, cancel: () => undefined, unresume: () => undefined, ended: () => undefined };
    this.now = p;
    void this.fetcher(song).then((view) => {
      if (this.now !== p || !view) return;
      if (this.engine) this.sound(p, songFrom(a, view.lead_ms));
      else setKaraoke(view);
    });
  }

  private sound(p: Playing, from: number): void {
    if (!this.engine) return;
    const media = this.make();
    media.preload = "auto";
    media.src = songUrl(p.song);
    const source = this.engine.source("music", { at: this.at });
    source.setScale(0, 0);
    source.attach(media);
    p.media = media;
    p.source = source;
    p.ended = () => {
      if (this.now === p) this.stop();
    };
    media.addEventListener("ended", p.ended);
    p.unresume = resumeOnDrop(media, () => p.ended());
    const start = (seek: number) => {
      const go = () => {
        media.removeEventListener("loadedmetadata", go);
        if (seek > 0 && Number.isFinite(media.duration) && seek >= media.duration) return;
        if (seek > 0) media.currentTime = seek;
        source.setScale(1, KARAOKE.fadeInSeconds);
        void media.play()?.catch?.(() => undefined);
      };
      if (media.readyState >= 1 || seek <= 0) go();
      else media.addEventListener("loadedmetadata", go);
    };
    if (from < 0) p.cancel = this.clock.after(() => start(0), -from * 1000);
    else start(from);
  }

  private release(p: Playing): void {
    p.cancel();
    p.unresume();
    if (p.media) {
      p.media.removeEventListener("ended", p.ended);
      p.media.pause();
      p.media.removeAttribute("src");
    }
    p.source?.dispose();
  }
}
