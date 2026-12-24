export type BootPart = "scene" | "panel";

export const BOOT_MIN_MS = 900;
export const BOOT_MAX_MS = 12_000;
export const BOOT_FADE_MS = 480;
export const BOOT_FADE_REDUCED_MS = 160;
export const PANEL_READY_EVENT = "engram-world-panel-ready";

const WORDS = {
  tr: { loading: "Engram World yükleniyor", ready: "Engram World hazır" },
  en: { loading: "Engram World is loading", ready: "Engram World is ready" },
};

export type Boot = { ready: (part: BootPart) => void; finished: () => boolean };

type Options = {
  wait: BootPart[];
  now?: () => number;
  min?: number;
  max?: number;
  lang?: "tr" | "en";
};

export function bootLang(win: Window | null | undefined): "tr" | "en" {
  try {
    const v = win?.localStorage.getItem("engram-world-lang");
    if (v === "tr" || v === "en") return v;
  } catch {
    return "tr";
  }
  return win?.navigator.language?.toLowerCase().startsWith("tr") ? "tr" : "en";
}

export function layoutFor(doc: Document, panelled: boolean): void {
  doc.body.classList.toggle("has-panel", panelled);
}

export function panelReady(win: Window | null | undefined = typeof window === "undefined" ? undefined : window): void {
  win?.dispatchEvent(new Event(PANEL_READY_EVENT));
}

export function startBoot(doc: Document, opts: Options): Boot {
  const win = doc.defaultView;
  const el = doc.getElementById("boot");
  const now = opts.now ?? (() => win?.performance.now() ?? 0);
  const min = opts.min ?? BOOT_MIN_MS;
  const max = opts.max ?? BOOT_MAX_MS;
  const words = WORDS[opts.lang ?? bootLang(win)];
  const reduced = win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const pending = new Set(opts.wait);
  let done = !el;
  let cap: ReturnType<typeof setTimeout> | null = null;
  el?.setAttribute("aria-label", words.loading);
  const finish = () => {
    if (done || !el) return;
    done = true;
    if (cap) clearTimeout(cap);
    win?.removeEventListener(PANEL_READY_EVENT, onPanel);
    setTimeout(() => {
      el.setAttribute("aria-busy", "false");
      el.setAttribute("aria-label", words.ready);
      el.classList.add("boot-out");
      setTimeout(() => el.remove(), reduced ? BOOT_FADE_REDUCED_MS : BOOT_FADE_MS);
    }, Math.max(0, min - now()));
  };
  const ready = (part: BootPart) => {
    pending.delete(part);
    if (pending.size === 0) finish();
  };
  const onPanel = () => ready("panel");
  if (!done) {
    win?.addEventListener(PANEL_READY_EVENT, onPanel);
    cap = setTimeout(finish, Math.max(0, max - now()));
    if (pending.size === 0) finish();
  }
  return { ready, finished: () => done };
}
