import { defaultMix, hear, readMix, readMusic, writeMix, writeMusic, type Heard, type Listener, type Mix, type MusicPrefs, type Placement, type Point, type Shape } from "./mix";
import { CATEGORIES, FOCUS, HEARING, MUSIC_CATEGORIES, OCCLUSION, RESUME, TAP, type Category } from "./rules";
import { watchPresence, type Page } from "../live/visibility";
import type { AudioReport } from "../protocol/AudioReport";

export const AUDIO_DEVICE_EVENT = "engram-audio-device";

export type RebuildReason = "device" | "unlock" | "wake" | "shell" | "return" | "route" | "stall" | "stuck" | "silent";

const SHELL_REASONS: readonly RebuildReason[] = ["device", "unlock", "wake", "shell"];

type Route = { sink: string; rate: number; output: number; base: number };

export type AudioCause = "start" | "presence" | "gesture" | "state" | "device" | "resume" | "rebuild" | "check" | "level";

export type Level = { rms_db: number; peak: number };

export function sinkOf(ctx: object | null): string {
  const sink = (ctx as { sinkId?: unknown } | null)?.sinkId;
  if (typeof sink === "string") return sink === "" ? "default" : "custom";
  if (typeof sink === "object" && sink !== null) return (sink as { type?: unknown }).type === "none" ? "silent" : "custom";
  return "unknown";
}

export function levelOf(tap: AnalyserNode | null): Level {
  if (!tap || typeof tap.getFloatTimeDomainData !== "function") return { rms_db: TAP.none, peak: -1 };
  const samples = new Float32Array(tap.fftSize);
  tap.getFloatTimeDomainData(samples);
  let sum = 0;
  let peak = 0;
  for (const v of samples) {
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const rms = samples.length ? Math.sqrt(sum / samples.length) : 0;
  return { rms_db: rms > 0 ? Math.max(TAP.silent, 20 * Math.log10(rms)) : TAP.silent, peak };
}

type Ctor = new () => AudioContext;

export type AudioHost = {
  AudioContext?: Ctor;
  webkitAudioContext?: Ctor;
  localStorage?: Storage;
  document?: Document;
  addEventListener?: Window["addEventListener"];
  removeEventListener?: Window["removeEventListener"];
  navigator?: { mediaDevices?: Pick<EventTarget, "addEventListener" | "removeEventListener"> };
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
  private wanted = false;
  private owned = false;
  private rebuilt: ((media: HTMLMediaElement | null) => void) | null = null;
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

  attached(): boolean {
    return this.media !== null;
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
    this.route(media);
    this.update();
  }

  whenRebuilt(fn: (media: HTMLMediaElement | null) => void): void {
    this.rebuilt = fn;
  }

  play(): Promise<void> {
    this.wanted = true;
    this.engine.resume();
    const m = this.media;
    return m?.play() ?? Promise.resolve();
  }

  pause(): void {
    this.wanted = false;
    this.media?.pause();
  }

  revive(): void {
    const m = this.media;
    if (m && this.wanted && m.paused && !m.ended) void m.play()?.catch?.(() => undefined);
  }

  rebind(): void {
    const old = this.media;
    this.unroute();
    if (!old && !this.rebuilt) {
      this.dispose();
      return;
    }
    if (old && !this.route(old)) {
      const next = this.swap(old);
      if (next) {
        const mine = this.owned;
        this.media = next;
        this.owned = true;
        this.rebuilt?.(next);
        old.pause();
        if (mine) old.removeAttribute("src");
        if (this.wanted && !this.disposed) void next.play()?.catch?.(() => undefined);
      }
    } else this.rebuilt?.(null);
    this.update();
  }

  private route(media: HTMLMediaElement): boolean {
    const ctx = this.engine.context();
    if (!ctx || this.engine.bypasses(this.category)) return false;
    try {
      this.chain = this.engine.chain(this.category, this.scale);
      this.fed = ctx.createMediaElementSource(media);
      this.fed.connect(this.chain.input);
      media.volume = 1;
      return true;
    } catch {
      this.unroute();
      return false;
    }
  }

  live(): boolean {
    return this.chain !== null;
  }

  routed(): boolean {
    return this.fed !== null;
  }

  direct(): boolean {
    const old = this.media;
    const next = old && this.fed ? this.copy(old) : null;
    if (!old || !next) return false;
    const mine = this.owned;
    this.unroute();
    this.media = next;
    this.owned = true;
    this.rebuilt?.(next);
    old.pause();
    if (mine) old.removeAttribute("src");
    if (this.wanted && !this.disposed) void next.play()?.catch?.(() => undefined);
    this.update();
    return true;
  }

  private swap(old: HTMLMediaElement): HTMLMediaElement | null {
    const next = this.copy(old);
    return next && this.route(next) ? next : null;
  }

  private copy(old: HTMLMediaElement): HTMLMediaElement | null {
    if (typeof old.cloneNode !== "function") return null;
    const next = old.cloneNode(false) as HTMLMediaElement;
    const at = old.currentTime;
    const seek = () => {
      next.removeEventListener("loadedmetadata", seek);
      try {
        next.currentTime = at;
      } catch {
        void 0;
      }
    };
    if (next.readyState >= 1) seek();
    else next.addEventListener("loadedmetadata", seek);
    return next;
  }

  private unroute(): void {
    this.fed?.disconnect();
    this.chain?.pan?.disconnect();
    this.chain?.filter.disconnect();
    this.chain?.gain.disconnect();
    this.chain?.level.disconnect();
    this.chain?.input.disconnect();
    this.fed = null;
    this.chain = null;
  }

  detach(): void {
    this.unroute();
    if (this.owned && this.media) {
      this.media.pause();
      this.media.removeAttribute("src");
    }
    this.owned = false;
    this.wanted = false;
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
  private taps: { fade: AnalyserNode | null; keep: AnalyserNode | null } = { fade: null, keep: null };
  private bypass = new Set<Category>();
  private zeroFor = 0;
  private musicZeroFor = 0;
  private retried = false;
  private moving: ReturnType<typeof setTimeout> | null = null;
  private movedFor: RebuildReason = "device";
  private reason: RebuildReason | "none" = "none";
  private route: Route | null = null;
  private sounded = false;
  private awaySince: number | null = null;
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
  private ran = false;
  private stuck: number | null = null;
  private retry: ReturnType<typeof setInterval> | null = null;
  private health: ReturnType<typeof setInterval> | null = null;
  private heard: { at: number; since: number; moved: boolean } | null = null;
  private asked = "none";
  private rebuilds = 0;
  private observers = new Set<(cause: AudioCause) => void>();
  private unwatch: (() => void) | null = null;

  constructor(
    private readonly host: AudioHost | null,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.mixNow = readMix(host?.localStorage ?? null);
    this.musicNow = readMusic(host?.localStorage ?? null);
  }

  watch(): () => void {
    const host = this.host;
    if (this.unwatch || !host?.addEventListener || !host.removeEventListener) return () => undefined;
    const on = host.addEventListener.bind(host);
    const off = host.removeEventListener.bind(host);
    const onGesture = () => {
      this.fadeTo();
      this.wake(true);
      this.tell("gesture");
    };
    const onDevice = (e: Event) => {
      const said = (e as CustomEvent<{ reason?: unknown } | undefined>).detail?.reason;
      this.deviceMoved(SHELL_REASONS.find((r) => r === said) ?? "device");
      this.wake();
      this.tell("device");
    };
    on(AUDIO_DEVICE_EVENT, onDevice);
    const devices = host.navigator?.mediaDevices;
    const unpresence = host.document
      ? watchPresence(host.document as unknown as Page, (p) => this.present(p.shown, p.focused), { addEventListener: on, removeEventListener: off })
      : () => undefined;
    on("pointerdown", onGesture, true);
    on("keydown", onGesture, true);
    devices?.addEventListener("devicechange", onDevice);
    this.unwatch = () => {
      unpresence();
      off("pointerdown", onGesture, true);
      off("keydown", onGesture, true);
      devices?.removeEventListener("devicechange", onDevice);
      off(AUDIO_DEVICE_EVENT, onDevice);
      if (this.moving !== null) clearTimeout(this.moving);
      this.moving = null;
      this.halt();
      if (this.health !== null) clearInterval(this.health);
      this.health = null;
      this.unwatch = null;
    };
    this.health = setInterval(() => this.check(), RESUME.checkMs);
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
      this.fade.gain.value = this.audible() ? 1 : FOCUS.floor;
      this.taps.fade = this.tap(ctx, this.fade);
      (this.taps.fade ?? this.fade).connect(ctx.destination);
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
      this.keep.gain.value = this.audibleFor("music") ? 1 : FOCUS.floor;
      this.taps.keep = this.tap(ctx, this.keep);
      (this.taps.keep ?? this.keep).connect(ctx.destination);
      this.musicMaster = ctx.createGain();
      this.musicMaster.gain.value = this.mixNow.master;
      this.musicMaster.connect(this.keep);
      CATEGORIES.forEach((c, i) => buses[i].connect(MUSIC_CATEGORIES.includes(c) ? this.musicMaster! : this.master!));
      ctx.addEventListener?.("statechange", this.onState);
      this.ctx = ctx;
      if (ctx.state === "running") this.ran = true;
      this.tell("start");
    } catch {
      this.failed = true;
    }
    return this.ctx;
  }

  resume(): void {
    const ctx = this.context();
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") this.ask(ctx);
  }

  private ask(ctx: AudioContext): void {
    this.asked = "pending";
    const settle = (result: string) => {
      if (this.ctx !== ctx) return;
      this.asked = result;
      this.tell("resume");
    };
    try {
      void Promise.resolve(ctx.resume()).then(
        () => settle("ok"),
        (e: unknown) => settle(typeof e === "object" && e !== null && "name" in e ? String((e as { name: unknown }).name) : "error"),
      );
    } catch (e) {
      settle(e instanceof Error ? e.name : "error");
    }
  }

  observe(fn: (cause: AudioCause) => void): () => void {
    this.observers.add(fn);
    return () => this.observers.delete(fn);
  }

  private tell(cause: AudioCause): void {
    for (const fn of [...this.observers]) fn(cause);
  }

  report(cause: AudioCause): AudioReport {
    const ctx = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    const doc = this.host?.document;
    let media = 0;
    let playing = 0;
    let loudest = 0;
    let loudestMedia = 0;
    for (const s of this.sources) {
      const heard = s.heard().gain * s.scaled() * this.mixNow.levels[s.category];
      loudest = Math.max(loudest, heard);
      if (s.attached()) {
        media += 1;
        loudestMedia = Math.max(loudestMedia, heard);
      }
      if (s.playing()) playing += 1;
    }
    const fade = levelOf(this.taps.fade);
    const keep = levelOf(this.taps.keep);
    return {
      cause,
      state: ctx?.state ?? "none",
      sample_rate: ctx?.sampleRate ?? 0,
      base_latency_ms: (ctx?.baseLatency ?? 0) * 1000,
      output_latency_ms: (ctx?.outputLatency ?? 0) * 1000,
      current_ms: (ctx?.currentTime ?? 0) * 1000,
      shown: this.shown,
      focused: this.focused,
      visibility: doc?.visibilityState ?? "none",
      has_focus: typeof doc?.hasFocus === "function" ? doc.hasFocus() : false,
      fade: this.fade?.gain.value ?? -1,
      keep: this.keep?.gain.value ?? -1,
      master: this.mixNow.master,
      sources: this.sources.size,
      media,
      playing,
      resume: this.asked,
      rebuilds: this.rebuilds,
      reason: this.reason,
      fade_rms_db: fade.rms_db,
      fade_peak: fade.peak,
      keep_rms_db: keep.rms_db,
      keep_peak: keep.peak,
      loudest,
      loudest_media: loudestMedia,
      sink: sinkOf(ctx),
      direct: this.bypass.size > 0,
    };
  }

  private tap(ctx: AudioContext, from: GainNode): AnalyserNode | null {
    if (typeof ctx.createAnalyser !== "function") return null;
    try {
      const tap = ctx.createAnalyser();
      tap.fftSize = TAP.size;
      from.connect(tap);
      return tap;
    } catch {
      return null;
    }
  }

  bypasses(category: Category): boolean {
    return this.bypass.has(category);
  }

  private loud(s: Source): boolean {
    return s.live() && this.audibleFor(s.category) && s.heard().gain * s.scaled() * this.mixNow.levels[s.category] >= TAP.minLevel;
  }

  private listenOut(ctx: AudioContext | null): void {
    const running = ctx?.state === "running" && this.shown && this.taps.fade !== null && this.taps.keep !== null;
    const sources = [...this.sources].filter((s) => this.loud(s));
    const music = sources.filter((s) => MUSIC_CATEGORIES.includes(s.category) && s.routed() && s.playing());
    const fadeZero = levelOf(this.taps.fade).peak < TAP.zero;
    const keepZero = levelOf(this.taps.keep).peak < TAP.zero;
    const all = running && this.audible() && (this.fade?.gain.value ?? 0) >= TAP.open && sources.length > 0 && fadeZero && keepZero;
    const tunes = running && (this.keep?.gain.value ?? 0) >= TAP.open && music.length > 0 && keepZero;
    this.zeroFor = all ? this.zeroFor + 1 : 0;
    this.musicZeroFor = tunes ? this.musicZeroFor + 1 : 0;
    if (this.zeroFor >= TAP.silentChecks && !this.retried) {
      this.retried = true;
      this.zeroFor = 0;
      this.musicZeroFor = 0;
      this.rebuild("silent");
      return;
    }
    if (this.musicZeroFor < TAP.silentChecks) return;
    this.musicZeroFor = 0;
    for (const c of MUSIC_CATEGORIES) this.bypass.add(c);
    for (const m of music) m.direct();
  }

  private deviceMoved(reason: RebuildReason): void {
    if (this.moving === null || reason !== "device") this.movedFor = reason;
    if (this.moving !== null) clearTimeout(this.moving);
    this.moving = setTimeout(() => {
      this.moving = null;
      const ctx = this.ctx;
      if (!ctx || ctx.state === "closed") return;
      this.rebuild(this.movedFor);
    }, RESUME.deviceMs);
  }

  private routeOf(ctx: AudioContext): Route {
    const c = ctx as AudioContext & { outputLatency?: number };
    return { sink: sinkOf(ctx), rate: ctx.sampleRate ?? 0, output: c.outputLatency ?? 0, base: ctx.baseLatency ?? 0 };
  }

  private watchRoute(ctx: AudioContext | null): void {
    if (!ctx || ctx.state !== "running") return;
    if (!this.sounded && (levelOf(this.taps.fade).peak >= TAP.zero || levelOf(this.taps.keep).peak >= TAP.zero)) this.sounded = true;
    const now = this.routeOf(ctx);
    const was = this.route;
    this.route = now;
    if (!was || !this.sounded) return;
    const moved = now.sink !== was.sink || now.rate !== was.rate || Math.abs(now.output - was.output) >= RESUME.latencyJump || Math.abs(now.base - was.base) >= RESUME.latencyJump;
    if (moved) this.rebuild("route");
  }

  private check(): void {
    const ctx = this.ctx;
    this.watchRoute(ctx);
    if (ctx !== this.ctx) {
      this.tell("check");
      return;
    }
    this.listenOut(ctx);
    const wanted = this.audible() || this.audibleFor("music");
    if (ctx?.state === "running" && wanted && this.shown) {
      const now = this.now();
      const at = ctx.currentTime;
      if (!this.heard) this.heard = { at, since: now, moved: false };
      else if (this.heard.at !== at) this.heard = { at, since: now, moved: true };
      else if (this.heard.moved && now - this.heard.since >= RESUME.rebuildMs) {
        this.heard = null;
        this.rebuild("stall");
      }
    } else this.heard = null;
    this.tell("check");
  }

  wake(gesture = false): void {
    const ctx = gesture ? this.context() : this.ctx;
    const wanted = this.audible() || this.audibleFor("music");
    if (!this.shown || !wanted) this.stuck = null;
    if (ctx?.state === "running") {
      this.ran = true;
      this.stuck = null;
    } else if (ctx && ctx.state !== "closed" && (wanted || gesture)) {
      this.ask(ctx);
      if (this.ran && this.shown && wanted) {
        const now = this.now();
        this.stuck ??= now;
        if (now - this.stuck >= RESUME.rebuildMs) this.rebuild("stuck");
      }
    }
    if (wanted) for (const s of [...this.sources]) s.revive();
    this.schedule();
  }

  private readonly onState = () => {
    const ctx = this.ctx;
    if (ctx?.state === "running") {
      this.ran = true;
      this.stuck = null;
      this.schedule();
    } else this.wake();
    this.tell("state");
  };

  private schedule(): void {
    const ctx = this.ctx;
    const want = this.unwatch !== null && this.ran && ctx !== null && ctx.state !== "running" && ctx.state !== "closed" && (this.audible() || this.audibleFor("music"));
    if (want && this.retry === null) this.retry = setInterval(() => this.wake(), RESUME.retryMs);
    else if (!want) this.halt();
  }

  private halt(): void {
    if (this.retry !== null) clearInterval(this.retry);
    this.retry = null;
  }

  private rebuild(reason: RebuildReason): void {
    this.reason = reason;
    this.route = null;
    this.sounded = false;
    const old = this.ctx;
    old?.removeEventListener?.("statechange", this.onState);
    this.ctx = null;
    this.failed = false;
    this.fade = this.master = this.keep = this.musicMaster = null;
    this.taps = { fade: null, keep: null };
    this.zeroFor = 0;
    this.musicZeroFor = 0;
    this.buses.clear();
    this.ran = false;
    this.stuck = null;
    this.heard = null;
    this.rebuilds += 1;
    const ctx = this.context();
    void old?.close?.().catch?.(() => undefined);
    if (!ctx) return;
    for (const s of [...this.sources]) if (!s.disposed) s.rebind();
    this.resume();
    this.tell("rebuild");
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
    this.present(shown, this.focused);
  }

  setFocused(focused: boolean): void {
    this.present(this.shown, focused);
  }

  private present(shown: boolean, focused: boolean): void {
    if (!shown) this.retried = false;
    const was = this.audible();
    this.shown = shown;
    this.focused = focused;
    const now = this.now();
    if (was && !this.audible()) this.awaySince = now;
    if (!was && this.audible()) {
      const away = this.awaySince;
      this.awaySince = null;
      if (away !== null && now - away >= RESUME.awayMs && this.ctx && this.ctx.state !== "closed") this.rebuild("return");
    }
    this.fadeTo();
    this.wake();
    this.tell("presence");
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
        const target = on ? 1 : FOCUS.floor;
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
