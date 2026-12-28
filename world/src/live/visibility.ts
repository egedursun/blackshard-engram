export const WINDOW_EVENT = "engram-window";

export type Shown = { visible: boolean; focused?: boolean };

export type Presence = { shown: boolean; focused: boolean };

export const PRESENCE = { pollMs: 500 };

type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export type Page = Target & { visibilityState?: DocumentVisibilityState; hasFocus?: () => boolean; defaultView?: Target | null };

const GESTURES = ["pointerdown", "keydown"] as const;

const PAGE_EVENTS = ["pagehide", "pageshow", "focus", "blur", WINDOW_EVENT] as const;

class Watch {
  private window = true;
  private front = false;
  private attention: boolean;
  private now: Presence;
  private fns = new Set<(p: Presence) => void>();
  private off: (() => void) | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly doc: Page,
    private readonly win: Target | null,
  ) {
    this.attention = this.live() ?? true;
    this.now = this.read();
  }

  private live(): boolean | null {
    return typeof this.doc.hasFocus === "function" ? this.doc.hasFocus() === true : null;
  }

  private read(): Presence {
    const has = this.live() === true;
    const shown = this.window && (this.doc.visibilityState === "visible" || has || this.front);
    return { shown, focused: shown && (has || this.attention) };
  }

  current(): Presence {
    return this.now;
  }

  subscribe(fn: (p: Presence) => void): () => void {
    this.fns.add(fn);
    if (!this.off) this.start();
    this.now = this.read();
    fn(this.now);
    this.schedule();
    return () => {
      this.fns.delete(fn);
      if (this.fns.size === 0) this.stop();
    };
  }

  private start(): void {
    const onPage = () => this.update(true);
    const onVisibility = () => {
      if (this.doc.visibilityState === "hidden") this.front = false;
      this.update(true);
    };
    const onWin = (e: Event) => {
      if (e.type === "blur" || e.type === "pagehide") {
        this.front = false;
        if (e.type === "blur") this.attention = false;
      } else if (e.type === "focus") this.engage();
      else if (e.type === WINDOW_EVENT) this.told((e as CustomEvent<Shown>).detail);
      onPage();
    };
    const onGesture = () => {
      this.engage();
      this.update(false);
    };
    this.doc.addEventListener?.("visibilitychange", onVisibility);
    for (const t of PAGE_EVENTS) this.win?.addEventListener(t, onWin);
    for (const t of GESTURES) this.win?.addEventListener(t, onGesture, true);
    this.off = () => {
      this.doc.removeEventListener?.("visibilitychange", onVisibility);
      for (const t of PAGE_EVENTS) this.win?.removeEventListener(t, onWin);
      for (const t of GESTURES) this.win?.removeEventListener(t, onGesture, true);
    };
  }

  private stop(): void {
    this.off?.();
    this.off = null;
    if (this.poll !== null) clearInterval(this.poll);
    this.poll = null;
  }

  private engage(): void {
    this.window = true;
    this.front = true;
    this.attention = true;
  }

  private told(detail: Shown | undefined): void {
    this.window = detail?.visible !== false;
    if (!this.window || detail?.focused === false) {
      this.front = false;
      if (detail?.focused === false) this.attention = false;
    } else if (detail?.focused === true) this.engage();
  }

  private update(always: boolean): void {
    const next = this.read();
    const changed = next.shown !== this.now.shown || next.focused !== this.now.focused;
    this.now = next;
    if (always || changed) for (const fn of [...this.fns]) fn(next);
    this.schedule();
  }

  private schedule(): void {
    const want = this.off !== null && this.live() !== null && !(this.now.shown && this.now.focused);
    if (want && this.poll === null) this.poll = setInterval(() => this.update(false), PRESENCE.pollMs);
    else if (!want && this.poll !== null) {
      clearInterval(this.poll);
      this.poll = null;
    }
  }
}

const watches = new WeakMap<object, Watch>();

export function presenceOf(doc: Page, win: Target | null = doc.defaultView ?? null): Watch {
  let w = watches.get(doc);
  if (!w) {
    w = new Watch(doc, win);
    watches.set(doc, w);
  }
  return w;
}

export function watchPresence(doc: Page, onChange: (p: Presence) => void, win?: Target | null): () => void {
  return presenceOf(doc, win).subscribe(onChange);
}

export function watchVisibility(doc: Document, onChange: (visible: boolean) => void): () => void {
  return watchPresence(doc, (p) => onChange(p.shown));
}

export function watchFocus(doc: Document, onChange: (focused: boolean) => void): () => void {
  return watchPresence(doc, (p) => onChange(p.focused));
}
