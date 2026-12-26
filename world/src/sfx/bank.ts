import { sfxUrl, soundById } from "./catalogue";
import { SFX } from "./rules";

export type Fetcher = (url: string) => Promise<ArrayBuffer>;

export type Decoder = { decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> };

type Entry = { buffer: AudioBuffer | null; loading: Promise<AudioBuffer | null> | null; used: number; failed: boolean };

export const fetchBytes: Fetcher = (url) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.arrayBuffer();
  });

export class SoundBank {
  private entries = new Map<string, Entry>();
  private clock = 0;

  constructor(
    private readonly decoder: () => Decoder | null,
    private readonly fetcher: Fetcher = fetchBytes,
    private readonly budget = SFX.decodedSeconds,
  ) {}

  ready(id: string): AudioBuffer | null {
    const e = this.entries.get(id);
    if (!e?.buffer) return null;
    e.used = ++this.clock;
    return e.buffer;
  }

  failed(id: string): boolean {
    return this.entries.get(id)?.failed ?? false;
  }

  load(id: string): Promise<AudioBuffer | null> {
    const e = this.entries.get(id);
    if (e?.buffer) {
      e.used = ++this.clock;
      return Promise.resolve(e.buffer);
    }
    if (e?.loading) return e.loading;
    if (e?.failed) return Promise.resolve(null);
    const sound = soundById(id);
    const decoder = this.decoder();
    if (!sound || !decoder) return Promise.resolve(null);
    const entry: Entry = { buffer: null, loading: null, used: ++this.clock, failed: false };
    entry.loading = this.fetcher(sfxUrl(sound))
      .then((bytes) => decoder.decodeAudioData(bytes))
      .then((buffer) => {
        entry.buffer = buffer;
        entry.loading = null;
        this.trim(id);
        return buffer;
      })
      .catch(() => {
        entry.loading = null;
        entry.failed = true;
        return null;
      });
    this.entries.set(id, entry);
    return entry.loading;
  }

  warm(ids: string[], idle: (run: () => void) => void): void {
    const queue = [...ids];
    const next = (): void => {
      if (!this.decoder()) {
        idle(next);
        return;
      }
      const id = queue.shift();
      if (id === undefined) return;
      void this.load(id).then(() => idle(next));
    };
    idle(next);
  }

  seconds(): number {
    let total = 0;
    for (const e of this.entries.values()) if (e.buffer) total += e.buffer.duration;
    return total;
  }

  held(): string[] {
    return [...this.entries].filter(([, e]) => e.buffer).map(([id]) => id);
  }

  private trim(keep: string): void {
    let total = this.seconds();
    const old = [...this.entries].filter(([id, e]) => e.buffer && id !== keep).sort((a, b) => a[1].used - b[1].used);
    for (const [id, e] of old) {
      if (total <= this.budget) break;
      total -= e.buffer!.duration;
      this.entries.delete(id);
    }
  }
}
