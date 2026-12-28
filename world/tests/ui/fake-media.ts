type Pending = { ok: () => void; no: (e: DOMException) => void };

type State = { paused: boolean; ready: boolean; error: { code: number } | null; pending: Pending[]; load: number; inflight: boolean };

export type MediaLog = { loads: string[]; played: string[]; aborted: number; refused: string[] };

const states = new WeakMap<HTMLMediaElement, State>();

function stateOf(el: HTMLMediaElement): State {
  let s = states.get(el);
  if (!s) {
    s = { paused: true, ready: false, error: null, pending: [], load: 0, inflight: false };
    states.set(el, s);
  }
  return s;
}

const MEDIA = /^(audio|video)\//;

export function fakeMedia(): { log: MediaLog; restore: () => void } {
  const proto = HTMLMediaElement.prototype;
  const elementProto = Element.prototype;
  const log: MediaLog = { loads: [], played: [], aborted: 0, refused: [] };
  const saved = {
    play: Object.getOwnPropertyDescriptor(proto, "play"),
    pause: Object.getOwnPropertyDescriptor(proto, "pause"),
    load: Object.getOwnPropertyDescriptor(proto, "load"),
    paused: Object.getOwnPropertyDescriptor(proto, "paused"),
    error: Object.getOwnPropertyDescriptor(proto, "error"),
    readyState: Object.getOwnPropertyDescriptor(proto, "readyState"),
    src: Object.getOwnPropertyDescriptor(proto, "src"),
    setAttribute: elementProto.setAttribute,
  };
  const settle = (el: HTMLMediaElement, s: State) => {
    const list = s.pending.splice(0);
    if (s.error) {
      for (const p of list) p.no(new DOMException("The element has no supported sources.", "NotSupportedError"));
      return;
    }
    if (!list.length) return;
    s.paused = false;
    log.played.push(el.getAttribute("src") ?? "");
    el.dispatchEvent(new Event("play"));
    el.dispatchEvent(new Event("playing"));
    for (const p of list) p.ok();
  };
  const fetchFor = (el: HTMLMediaElement, s: State, url: string) => {
    const mine = s.load;
    s.inflight = true;
    log.loads.push(url);
    void (async () => {
      let fine = false;
      try {
        const res = await fetch(url);
        fine = res.ok && MEDIA.test(res.headers.get("content-type") ?? "");
      } catch {
        fine = false;
      }
      if (s.load !== mine) return;
      s.inflight = false;
      if (fine) {
        s.ready = true;
        el.dispatchEvent(new Event("loadedmetadata"));
        if (el.autoplay && !s.pending.length) s.pending.push({ ok: () => undefined, no: () => undefined });
      } else {
        s.error = { code: 4 };
        log.refused.push(url);
        el.dispatchEvent(new Event("error"));
      }
      settle(el, s);
    })();
  };
  const restart = (el: HTMLMediaElement) => {
    const s = stateOf(el);
    s.load += 1;
    s.ready = false;
    s.error = null;
    s.inflight = false;
    if (s.pending.length) log.aborted += s.pending.length;
    for (const p of s.pending.splice(0)) p.no(new DOMException("The play() request was interrupted by a new load request.", "AbortError"));
    if (!s.paused) {
      s.paused = true;
      el.dispatchEvent(new Event("pause"));
    }
    const src = el.getAttribute("src");
    const eager = el.getAttribute("preload") !== "none" || el.autoplay;
    if (src && eager) fetchFor(el, s, src);
  };
  Object.defineProperty(proto, "paused", { configurable: true, get(this: HTMLMediaElement) { return stateOf(this).paused; } });
  Object.defineProperty(proto, "error", { configurable: true, get(this: HTMLMediaElement) { return stateOf(this).error; } });
  Object.defineProperty(proto, "readyState", { configurable: true, get(this: HTMLMediaElement) { return stateOf(this).ready ? 4 : 0; } });
  Object.defineProperty(proto, "src", {
    configurable: true,
    get(this: HTMLMediaElement) {
      return this.getAttribute("src") ?? "";
    },
    set(this: HTMLMediaElement, v: string) {
      this.setAttribute("src", v);
    },
  });
  elementProto.setAttribute = function (this: Element, name: string, value: string) {
    saved.setAttribute.call(this, name, value);
    if (this instanceof HTMLMediaElement && name.toLowerCase() === "src") restart(this);
  };
  Object.defineProperty(proto, "load", { configurable: true, writable: true, value: function (this: HTMLMediaElement) { restart(this); } });
  Object.defineProperty(proto, "pause", {
    configurable: true,
    writable: true,
    value: function (this: HTMLMediaElement) {
      const s = stateOf(this);
      if (s.pending.length) log.aborted += s.pending.length;
      for (const p of s.pending.splice(0)) p.no(new DOMException("The play() request was interrupted by a call to pause().", "AbortError"));
      if (s.paused) return;
      s.paused = true;
      this.dispatchEvent(new Event("pause"));
    },
  });
  Object.defineProperty(proto, "play", {
    configurable: true,
    writable: true,
    value: function (this: HTMLMediaElement) {
      const s = stateOf(this);
      const src = this.getAttribute("src");
      if (!src || s.error) return Promise.reject(new DOMException("The element has no supported sources.", "NotSupportedError"));
      const promise = new Promise<void>((ok, no) => s.pending.push({ ok, no }));
      if (s.ready) settle(this, s);
      else if (!s.inflight) fetchFor(this, s, src);
      return promise;
    },
  });
  const restore = () => {
    for (const key of ["play", "pause", "load", "paused", "error", "readyState", "src"] as const) {
      const d = saved[key];
      if (d) Object.defineProperty(proto, key, d);
      else delete (proto as unknown as Record<string, unknown>)[key];
    }
    elementProto.setAttribute = saved.setAttribute;
  };
  return { log, restore };
}
