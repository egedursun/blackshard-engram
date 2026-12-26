import { worldAudio, type AudioEngine, type Source } from "../../../audio/engine";
import type { Category } from "../../../audio/rules";
import { sounds } from "../../sound";
import local from "./sounds.json";
import { SOUND } from "./rules";

type Known = { id: string; category: Category; url: string; trim: number };

type Catalogue = { soundById(id: string): { id: string; category: string } | null; sfxUrl(s: { id: string }): string; trimOf(id: string): number };

type LocalSound = { id: string; category: Category; file: string; trim: number };

export type CueOptions = { gain?: number; rate?: number; pan?: number };

export type LoopHandle = { set(gain: number, rate?: number): void; stop(): void };

const found = import.meta.glob<Catalogue>("../../../sfx/catalogue.ts", { eager: true });

let catalogue: Catalogue | null = Object.values(found)[0] ?? null;

let engineOf: () => AudioEngine | null = () => worldAudio();

const buffers = new Map<string, Promise<AudioBuffer | null>>();

const decoded = new Map<string, AudioBuffer>();

export function useCatalogue(c: Catalogue | null, engine?: () => AudioEngine | null): void {
  catalogue = c;
  buffers.clear();
  decoded.clear();
  if (engine) engineOf = engine;
}

export function soundsLive(): boolean {
  return catalogue !== null && sounds.enabled;
}

function known(id: string): Known | null {
  if (!catalogue) return null;
  const mine = (local as LocalSound[]).find((s) => s.id === id);
  if (mine) return { id, category: mine.category, url: `${SOUND.route}${mine.file}`, trim: mine.trim };
  const s = catalogue.soundById(id);
  return s ? { id, category: s.category as Category, url: catalogue.sfxUrl(s), trim: catalogue.trimOf(id) } : null;
}

function buffer(k: Known, engine: AudioEngine): Promise<AudioBuffer | null> {
  let b = buffers.get(k.id);
  if (!b) {
    const ctx = engine.context();
    if (!ctx || typeof fetch !== "function") return Promise.resolve(null);
    b = fetch(k.url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((bytes) => ctx.decodeAudioData(bytes))
      .then((b) => {
        decoded.set(k.id, b);
        return b;
      })
      .catch(() => null);
    buffers.set(k.id, b);
  }
  return b;
}

export function preloadCues(ids: string[]): void {
  if (!soundsLive()) return;
  const engine = engineOf();
  if (!engine) return;
  for (const id of ids) {
    const k = known(id);
    if (k) void buffer(k, engine);
  }
}

function start(id: string, o: CueOptions, loop: boolean): { node: AudioBufferSourceNode; source: Source } | null {
  if (!soundsLive()) return null;
  const engine = engineOf();
  const k = known(id);
  const ctx = engine?.context();
  if (!engine || !k || !ctx) return null;
  const buf = decoded.get(k.id);
  if (!buf) {
    void buffer(k, engine);
    return null;
  }
  const source = engine.source(k.category, {});
  const input = source.input();
  if (!input) {
    source.dispose();
    return null;
  }
  const node = ctx.createBufferSource();
  node.buffer = buf;
  node.loop = loop;
  node.playbackRate.value = o.rate ?? 1;
  let out: AudioNode = node;
  if (o.pan !== undefined && typeof ctx.createStereoPanner === "function") {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, o.pan));
    node.connect(p);
    out = p;
  }
  out.connect(input);
  source.setScale(Math.max(0, (o.gain ?? 1) * k.trim * SOUND.gain), 0);
  engine.resume();
  node.onended = () => {
    node.disconnect();
    source.dispose();
  };
  node.start();
  return { node, source };
}

export function playCue(id: string, o: CueOptions = {}): boolean {
  return start(id, o, false) !== null;
}

export function loopCue(id: string, o: CueOptions = {}): LoopHandle | null {
  const made = start(id, o, true);
  if (!made) return null;
  const k = known(id);
  const trim = (k?.trim ?? 1) * SOUND.gain;
  return {
    set(gain, rate) {
      made.source.setScale(Math.max(0, gain * trim), SOUND.ramp);
      if (rate !== undefined) made.node.playbackRate.value = rate;
    },
    stop() {
      made.source.setScale(0, SOUND.ramp);
      setTimeout(() => {
        try {
          made.node.stop();
        } catch {
          made.source.dispose();
        }
      }, SOUND.ramp * 4000);
    },
  };
}
