import type { AudioEngine, Source } from "../audio/engine";
import type { CalendarView } from "../protocol/CalendarView";
import type { DayPart } from "../protocol/DayPart";
import type { Season } from "../protocol/Season";
import { ambientTracks, musicUrl, type Track } from "./catalogue";
import { AMBIENT } from "./rules";
import { resumeOnDrop } from "../audio/resume";

export type Clock = { every(run: () => void, ms: number): () => void; after(run: () => void, ms: number): () => void };

export const realClock: Clock = {
  every: (run, ms) => {
    const h = setInterval(run, ms);
    return () => clearInterval(h);
  },
  after: (run, ms) => {
    const h = setTimeout(run, ms);
    return () => clearTimeout(h);
  },
};

export type Moment = Pick<CalendarView, "part" | "season">;

export function pickAmbient(tracks: Track[], at: Moment, last: string | null, random: () => number): Track | null {
  const fits = tracks.filter((t) => t.ambient?.parts.includes(at.part));
  const both = fits.filter((t) => t.ambient?.seasons.includes(at.season));
  const pool = both.length > 0 ? both : fits.length > 0 ? fits : tracks;
  const fresh = pool.length > 1 ? pool.filter((t) => t.id !== last) : pool;
  if (fresh.length === 0) return null;
  return fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))];
}

export function duckOf(engine: Pick<AudioEngine, "playing">): number {
  return engine.playing("music") || engine.playing("voice") ? AMBIENT.duck : 1;
}

type Playing = { track: Track; media: HTMLAudioElement; source: Source; ended: () => void; unresume: () => void };

export type DirectorView = { playing: string | null; part: DayPart; season: Season; duck: number; waiting: boolean; fading: number };

export class AmbientDirector {
  private at: Moment;
  private now: Playing | null = null;
  private fading = new Set<Playing>();
  private last: string | null = null;
  private waiting: (() => void) | null = null;
  private ticking: (() => void) | null = null;
  private duck = 1;
  private blocked = false;

  constructor(
    private readonly engine: AudioEngine,
    private readonly make: () => HTMLAudioElement,
    at: Moment,
    private readonly clock: Clock = realClock,
    private readonly random: () => number = Math.random,
    private readonly tracks: Track[] = ambientTracks(),
  ) {
    this.at = { part: at.part, season: at.season };
  }

  start(): void {
    if (this.ticking) return;
    this.ticking = this.clock.every(() => this.tick(), AMBIENT.tickMs);
    this.tick();
  }

  dispose(): void {
    this.ticking?.();
    this.ticking = null;
    this.waiting?.();
    this.waiting = null;
    if (this.now) this.release(this.now);
    for (const p of this.fading) this.release(p);
    this.fading.clear();
    this.now = null;
  }

  view(): DirectorView {
    return { playing: this.now?.track.id ?? null, part: this.at.part, season: this.at.season, duck: this.duck, waiting: this.waiting !== null, fading: this.fading.size };
  }

  setCalendar(at: Moment): void {
    const moved = at.part !== this.at.part;
    this.at = { part: at.part, season: at.season };
    if (moved && this.now && !this.now.track.ambient?.parts.includes(at.part)) {
      this.fadeOut(this.now);
      this.now = null;
      this.play();
    }
  }

  tick(): void {
    if (!this.engine.musicPrefs().ambient) {
      this.waiting?.();
      this.waiting = null;
      if (this.now) this.fadeOut(this.now);
      this.now = null;
      return;
    }
    const duck = duckOf(this.engine);
    if (duck !== this.duck) {
      this.duck = duck;
      this.now?.source.setScale(duck, AMBIENT.duckSeconds);
    }
    if (!this.now && !this.waiting) this.wait(AMBIENT.firstMs);
    if (this.now && this.blocked) this.resume(this.now);
  }

  private wait(ms: number): void {
    this.waiting = this.clock.after(() => {
      this.waiting = null;
      this.play();
    }, ms);
  }

  private gapMs(): number {
    const [lo, hi] = AMBIENT.gapMs;
    return lo + Math.floor(this.random() * (hi - lo));
  }

  private play(): void {
    if (this.now || !this.engine.musicPrefs().ambient) return;
    const track = pickAmbient(this.tracks, this.at, this.last, this.random);
    if (!track) return;
    const media = this.make();
    media.preload = "auto";
    media.src = musicUrl(track);
    const source = this.engine.source("ambient_music");
    source.setScale(0, 0);
    source.attach(media);
    source.setScale(this.duck, AMBIENT.fadeInSeconds);
    const p: Playing = { track, media, source, ended: () => this.ended(p), unresume: () => undefined };
    media.addEventListener("ended", p.ended);
    p.unresume = resumeOnDrop(media, () => this.ended(p));
    this.now = p;
    this.last = track.id;
    this.resume(p);
  }

  private resume(p: Playing): void {
    const started = p.media.play();
    this.blocked = false;
    void started?.catch?.(() => {
      if (this.now === p) this.blocked = true;
    });
  }

  private ended(p: Playing): void {
    if (this.now !== p) return;
    this.release(p);
    this.now = null;
    this.wait(this.gapMs());
  }

  private fadeOut(p: Playing): void {
    this.fading.add(p);
    p.source.setScale(0, AMBIENT.fadeOutSeconds);
    this.clock.after(() => {
      this.fading.delete(p);
      this.release(p);
    }, AMBIENT.fadeOutSeconds * 1000 + AMBIENT.releaseMs);
  }

  private release(p: Playing): void {
    p.unresume();
    p.media.removeEventListener("ended", p.ended);
    p.media.pause();
    p.media.removeAttribute("src");
    p.source.dispose();
  }
}

export function startAmbient(engine: AudioEngine, at: Moment): AmbientDirector {
  const director = new AmbientDirector(engine, () => new Audio(), at);
  director.start();
  return director;
}
