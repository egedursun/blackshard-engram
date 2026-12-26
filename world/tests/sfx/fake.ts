import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { roomOf } from "../../src/audio/rooms";
import { SoundBank } from "../../src/sfx/bank";
import { soundById } from "../../src/sfx/catalogue";
import { Player, SfxDirector } from "../../src/sfx/director";
import type { DayPart } from "../../src/protocol/DayPart";
import { FakeContext, FakeNode, FakeParam, fakeHost } from "../audio/fake";

export class FakeBuffer {
  constructor(
    readonly id: string,
    readonly duration: number,
  ) {}
}

export class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = new FakeParam(1);
  started: { when: number; offset: number } | null = null;
  stopped = false;
  onended: (() => void) | null = null;
  start(when = 0, offset = 0) {
    this.started = { when, offset };
  }
  stop() {
    this.stopped = true;
  }
  end() {
    this.stopped = true;
    this.onended?.();
  }
}

export class SfxContext extends FakeContext {
  sources: FakeBufferSource[] = [];
  createBufferSource() {
    const s = new FakeBufferSource();
    this.sources.push(s);
    return s;
  }
}

export function idOf(url: string): string {
  return url.replace(/^\/sfx\//, "").replace(/\.opus$/, "");
}

export type Fetch = (url: string) => Promise<ArrayBuffer>;

export const bytesOf = (url: string) => new TextEncoder().encode(idOf(url)).buffer as ArrayBuffer;

export function fakeBank(fetcher: Fetch = async (url) => bytesOf(url), budget?: number): SoundBank {
  return new SoundBank(
    () => ({ decodeAudioData: async (bytes: ArrayBuffer) => new FakeBuffer(new TextDecoder().decode(bytes), soundById(new TextDecoder().decode(bytes))!.seconds) as unknown as AudioBuffer }),
    fetcher,
    budget,
  );
}

export type Timer = { at: number; run: () => void };

export function sfxRig(part: DayPart = "noon", random: () => number = () => 0.5, made?: (later: (run: () => void, ms: number) => void) => SoundBank) {
  const fake = fakeHost();
  const host = { ...fake.host, AudioContext: SfxContext };
  const engine = new AudioEngine(host as unknown as AudioHost);
  engine.useRooms(roomOf);
  engine.watch();
  const ctx = engine.context() as unknown as SfxContext;
  const timers: Timer[] = [];
  let clock = 0;
  const later = (run: () => void, ms: number) => void timers.push({ at: clock + ms, run });
  const bank = made ? made(later) : fakeBank();
  const player = new Player(engine, bank, later, random);
  const director = new SfxDirector(player, part);
  const advance = (ms: number) => {
    clock += ms;
    for (const t of timers.filter((x) => x.at <= clock)) {
      timers.splice(timers.indexOf(t), 1);
      t.run();
    }
  };
  const played = () => ctx.sources.filter((s) => s.started).map((s) => s.buffer!.id);
  const playing = () => ctx.sources.filter((s) => s.started && !s.stopped).map((s) => s.buffer!.id);
  return { engine, ctx, bank, player, director, advance, played, playing, ...fake };
}

export async function warm(bank: SoundBank, ids: Iterable<string>): Promise<void> {
  await Promise.all([...ids].map((id) => bank.load(id)));
}

export function pathTo(node: FakeNode, end: FakeNode): FakeNode[] | null {
  if (node === end) return [node];
  for (const o of node.outs) {
    const rest = pathTo(o, end);
    if (rest) return [node, ...rest];
  }
  return null;
}
