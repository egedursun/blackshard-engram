import { defaultMix, hear, readMix, readMusic, writeMix, writeMusic, type Heard, type Listener, type Mix, type MusicPrefs, type Placement, type Point, type Shape } from "./mix";
import { CATEGORIES, FOCUS, HEARING, MUSIC_CATEGORIES, OCCLUSION, type Category } from "./rules";
import { WINDOW_EVENT, type Shown } from "../live/visibility";

type Ctor = new () => AudioContext;

export type AudioHost = {
  AudioContext?: Ctor;
  webkitAudioContext?: Ctor;
  localStorage?: Storage;
  document?: Document;
  addEventListener?: Window["addEventListener"];
  removeEventListener?: Window["removeEventListener"];
};

export type RoomOf = (p: Point) => string | null;

export type SourceOptions = { anchor?: string; at?: Point; floor?: number; cutoff?: number; reach?: number; walled?: boolean; flat?: boolean };

const FLAT: Heard = { gain: 1, cutoff: OCCLUSION.open, pan: 0, occluded: false };

type Chain = { input: GainNode; level: GainNode; gain: GainNode; filter: BiquadFilterNode; pan: StereoPannerNode | null };

export class Source {
  private chain: Chain | null = null;
  private media: HTMLMediaElement | null = null;
  private fed: MediaElementAudioSourceNode | null = null;
  private heardNow: Heard;
  private scale = 1;
  disposed = false;

  constructor(
    private readonly engine: AudioEngine,
    readonly category: Category,
    private readonly options: SourceOptions,
  ) {
    this.heardNow = this.hearNow();
  }

  private hearNow(): Heard {
    return this.options.flat ? FLAT : this.engine.hearAt(this.placement(), this.shape());
  }

  shape(): Shape {
    return { floor: this.options.floor ?? 0, cutoff: this.options.cutoff ?? OCCLUSION.cutoff, reach: this.options.reach, walled: this.options.walled };
  }

  placement(): Placement {
    const p = (this.options.anchor ? this.engine.anchorOf(this.options.anchor) : null) ?? this.options.at ?? this.engine.listenerAt();
    return { x: p.x, z: p.z, room: this.engine.roomAt(p) };
  }

  heard(): Heard {
    return this.heardNow;
  }

  input(): AudioNode | null {
    if (!this.chain && this.engine.context()) this.chain = this.engine.chain(this.category, this.scale);
    this.update();
    return this.chain?.input ?? null;
  }

  playing(): boolean {
    const m = this.media;
    return m !== null && !m.paused && !m.ended;
  }

  scaled(): number {
    return this.scale;
  }

  setScale(value: number, seconds: number): void {
    this.scale = Math.min(1, Math.max(0, value));
    const level = this.chain?.level.gain;
    const ctx = this.engine.context();
    if (level && ctx) {
      const at = ctx.currentTime;
      level.cancelScheduledValues(at);
      if (seconds > 0) level.setTargetAtTime(this.scale, at, seconds / 3);
      else level.setValueAtTime(this.scale, at);
    }
    if (!this.chain) this.update();
  }

  attach(media: HTMLMediaElement): void {
    if (this.media === media) return;
    this.detach();
    this.media = media;
    this.engine.resume();
    const ctx = this.engine.context();
    if (ctx) {
      try {
        this.chain = this.engine.chain(this.category, this.scale);
        this.fed = ctx.createMediaElementSource(media);
        this.fed.connect(this.chain.input);
        media.volume = 1;
      } catch {
        this.chain = null;
        this.fed = null;
      }
    }
    this.update();
  }

  detach(): void {
    this.fed?.disconnect();
    this.chain?.pan?.disconnect();
    this.chain?.filter.disconnect();
    this.chain?.gain.disconnect();
    this.chain?.level.disconnect();
    this.chain?.input.disconnect();
    this.fed = null;
    this.chain = null;
    this.media = null;
  }

  update(): void {
    this.heardNow = this.hearNow();
    const h = this.heardNow;
    if (this.chain) {
      const ctx = this.engine.context();
      const at = ctx?.currentTime ?? 0;
      this.chain.gain.gain.setTargetAtTime(h.gain, at, HEARING.smooth);
      this.chain.filter.frequency.setTargetAtTime(h.cutoff, at, HEARING.smooth);
      this.chain.pan?.pan.setTargetAtTime(h.pan, at, HEARING.smooth);
    } else if (this.media) {
      this.media.volume = Math.min(1, Math.max(0, h.gain * this.scale * this.engine.levelOf(this.category)));
    }
  }

  dispose(): void {
    this.detach();
    this.disposed = true;
    this.engine.drop(this);
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private failed = false;
  private master: GainNode | null = null;
  private fade: GainNode | null = null;
  private keep: GainNode | null = null;
  private musicMaster: GainNode | null = null;
  private buses = new Map<Category, GainNode>();
  private mixNow: Mix;
  private musicNow: MusicPrefs;
  private listener: Listener = { x: 0, z: 0, width: HEARING.nearWidth, room: null };
  private anchors = new Map<string, Point>();
  private sources = new Set<Source>();
  private listeners = new Set<(mix: Mix) => void>();
  private musicListeners = new Set<(prefs: MusicPrefs) => void>();
  private rooms: RoomOf = () => null;
  private shown = true;
  private focused = true;
  private unwatch: (() => void) | null = null;

  constructor(private readonly host: AudioHost | null) {
    this.mixNow = readMix(host?.localStorage ?? null);
    this.musicNow = readMusic(host?.localStorage ?? null);
  }

  watch(): () => void {
    const host = this.host;
    if (this.unwatch || !host?.addEventListener || !host.removeEventListener) return () => undefined;
    const on = host.addEventListener.bind(host);
    const off = host.removeEventListener.bind(host);
    const doc = host.document;
    const onVisibility = () => this.setShown(doc?.visibilityState !== "hidden");
    const onWindow = (e: Event) => this.setShown((e as CustomEvent<Shown>).detail?.visible !== false);
    const onBlur = () => this.setFocused(false);
    const onFocus = () => this.setFocused(true);
    const onGesture = () => this.resume();
    doc?.addEventListener("visibilitychange", onVisibility);
    on(WINDOW_EVENT, onWindow);
    on("blur", onBlur);
    on("focus", onFocus);
    on("pointerdown", onGesture, true);
    on("keydown", onGesture, true);
    this.unwatch = () => {
      doc?.removeEventListener("visibilitychange", onVisibility);
      off(WINDOW_EVENT, onWindow);
      off("blur", onBlur);
      off("focus", onFocus);
      off("pointerdown", onGesture, true);
      off("keydown", onGesture, true);
      this.unwatch = null;
    };
    return this.unwatch;
  }

  context(): AudioContext | null {
    if (this.ctx || this.failed) return this.ctx;
    const Ctor = this.host?.AudioContext ?? this.host?.webkitAudioContext;
    if (!Ctor) {
      this.failed = true;
      return null;
    }
    try {
      const ctx = new Ctor();
      this.fade = ctx.createGain();
      this.fade.gain.value = this.audible() ? 1 : 0;
      this.fade.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.mixNow.master;
      this.master.connect(this.fade);
      const buses = CATEGORIES.map((c) => {
        const bus = ctx.createGain();
        bus.gain.value = this.mixNow.levels[c];
        this.buses.set(c, bus);
        return bus;
      });
      this.keep = ctx.createGain();
      this.keep.gain.value = this.audibleFor("music") ? 1 : 0;
      this.keep.connect(ctx.destination);
      this.musicMaster = ctx.createGain();
      this.musicMaster.gain.value = this.mixNow.master;
      this.musicMaster.connect(this.keep);
      CATEGORIES.forEach((c, i) => buses[i].connect(MUSIC_CATEGORIES.includes(c) ? this.musicMaster! : this.master!));
      this.ctx = ctx;
    } catch {
      this.failed = true;
    }
    return this.ctx;
  }

  resume(): void {
    const ctx = this.context();
    if (ctx?.state === "suspended") void ctx.resume().catch(() => undefined);
  }

  chain(category: Category, scale = 1): Chain {
    const ctx = this.context()!;
    const input = ctx.createGain();
    const level = ctx.createGain();
    level.gain.value = scale;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = OCCLUSION.open;
    const pan = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    input.connect(level).connect(gain).connect(filter);
    if (pan) filter.connect(pan).connect(this.buses.get(category)!);
    else filter.connect(this.buses.get(category)!);
    return { input, level, gain, filter, pan };
  }

  useRooms(rooms: RoomOf): void {
    this.rooms = rooms;
    this.refresh();
  }

  roomAt(p: Point): string | null {
    return this.rooms(p);
  }

  listen(x: number, z: number, width: number): void {
    const l = this.listener;
    if (l.x === x && l.z === z && l.width === width) return;
    this.listener = { x, z, width, room: this.rooms({ x, z }) };
    this.refresh();
  }

  listenerAt(): Listener {
    return this.listener;
  }

  place(anchor: string, x: number, z: number): void {
    const was = this.anchors.get(anchor);
    if (was && was.x === x && was.z === z) return;
    this.anchors.set(anchor, { x, z });
    this.refresh();
  }

  anchorOf(anchor: string): Point | null {
    return this.anchors.get(anchor) ?? null;
  }

  hearAt(at: Placement, shape: Shape): Heard {
    return hear(this.listener, at, shape);
  }

  source(category: Category, options: SourceOptions = {}): Source {
    const s = new Source(this, category, options);
    this.sources.add(s);
    return s;
  }

  drop(source: Source): void {
    this.sources.delete(source);
  }

  playing(category: Category): boolean {
    for (const s of this.sources) if (s.category === category && s.playing()) return true;
    return false;
  }

  private refresh(): void {
    for (const s of this.sources) s.update();
  }

  mix(): Mix {
    return this.mixNow;
  }

  levelOf(category: Category): number {
    return this.mixNow.master * this.mixNow.levels[category] * (this.audibleFor(category) ? 1 : 0);
  }

  setMix(next: Mix): void {
    this.mixNow = next;
    writeMix(this.host?.localStorage ?? null, next);
    const at = this.ctx?.currentTime ?? 0;
    this.master?.gain.setTargetAtTime(next.master, at, HEARING.smooth);
    this.musicMaster?.gain.setTargetAtTime(next.master, at, HEARING.smooth);
    for (const c of CATEGORIES) this.buses.get(c)?.gain.setTargetAtTime(next.levels[c], at, HEARING.smooth);
    this.refresh();
    for (const fn of this.listeners) fn(next);
  }

  setMaster(value: number): void {
    this.setMix({ ...this.mixNow, master: value });
  }

  setLevel(category: Category, value: number): void {
    this.setMix({ ...this.mixNow, levels: { ...this.mixNow.levels, [category]: value } });
  }

  reset(): void {
    this.setMix(defaultMix());
  }

  subscribe(fn: (mix: Mix) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  musicPrefs(): MusicPrefs {
    return this.musicNow;
  }

  setMusicPrefs(patch: Partial<MusicPrefs>): void {
    this.musicNow = { ...this.musicNow, ...patch };
    writeMusic(this.host?.localStorage ?? null, this.musicNow);
    this.fadeTo();
    for (const fn of this.musicListeners) fn(this.musicNow);
  }

  subscribeMusic(fn: (prefs: MusicPrefs) => void): () => void {
    this.musicListeners.add(fn);
    return () => this.musicListeners.delete(fn);
  }

  audible(): boolean {
    return this.shown && this.focused;
  }

  audibleFor(category: Category): boolean {
    return this.audible() || (this.musicNow.background && MUSIC_CATEGORIES.includes(category));
  }

  setShown(shown: boolean): void {
    this.shown = shown;
    this.fadeTo();
  }

  setFocused(focused: boolean): void {
    this.focused = focused;
    this.fadeTo();
  }

  private fadeTo(): void {
    if (this.ctx) {
      const at = this.ctx.currentTime;
      for (const [node, on] of [
        [this.fade, this.audible()],
        [this.keep, this.audibleFor("music")],
      ] as const) {
        if (!node) continue;
        const g = node.gain;
        const target = on ? 1 : 0;
        g.cancelScheduledValues(at);
        g.setValueAtTime(g.value, at);
        g.linearRampToValueAtTime(target, at + (on ? FOCUS.in : FOCUS.out));
      }
    }
    this.refresh();
  }
}

let current: AudioEngine | null = null;

export function worldAudio(): AudioEngine {
  if (!current) {
    current = new AudioEngine(typeof window === "undefined" ? null : (window as unknown as AudioHost));
    current.watch();
  }
  return current;
}

export function setWorldAudio(engine: AudioEngine | null): void {
  current = engine;
}
