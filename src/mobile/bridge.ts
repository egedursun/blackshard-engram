import { OPEN_PAGE_EVENT, OPEN_PAGE_KEY, PAGE_SHOWN_EVENT } from "@/lib/open-page";
import type { Link } from "./link";
import { RemoteError } from "./link";

export function serveFiles(link: Link): () => void {
  if (!("serviceWorker" in navigator)) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; path?: string; start?: number; end?: number | null } | null;
    if (!data || data.type !== "blackshard-file" || !event.ports[0]) return;
    const port = event.ports[0];
    const stop = new AbortController();
    port.onmessage = (message) => {
      if (message.data === "cancel") stop.abort();
    };
    void link
      .file(
        data.path ?? "",
        data.start ?? 0,
        data.end ?? null,
        (head) => port.postMessage({ head }),
        (chunk) => {
          if (stop.signal.aborted) return;
          const buffer = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer;
          port.postMessage({ chunk: buffer }, [buffer]);
        },
        stop.signal,
      )
      .then(() => port.postMessage({ done: true }))
      .catch((err: unknown) => stop.signal.aborted || port.postMessage({ error: err instanceof Error ? err.message : String(err), status: err instanceof RemoteError ? err.code : "unknown" }));
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}


export function listenForPages(): () => void {
  const hash = /[#&]open=([a-z]+)/.exec(window.location.hash);
  if (hash) {
    try {
      sessionStorage.setItem(OPEN_PAGE_KEY, hash[1]);
    } catch {
      return () => undefined;
    }
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  if (!("serviceWorker" in navigator)) return () => undefined;
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; page?: string } | null;
    if (data?.type === "blackshard-open" && data.page) window.dispatchEvent(new CustomEvent(OPEN_PAGE_EVENT, { detail: data.page }));
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}

export function fileUrlFor(path: string): string {
  return new URL(`./__file/${encodeURIComponent(path)}`, document.baseURI).toString();
}

const TYPED = new Set(["text", "search", "email", "url", "tel", "password", "number", "date", "datetime-local", "time", "month", "week"]);

function typing(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return TYPED.has(el.type) && !el.readOnly && !el.disabled;
  return el instanceof HTMLElement && el.isContentEditable;
}

function unsentInput(): boolean {
  if (typing(document.activeElement)) return true;
  for (const el of document.querySelectorAll("input, textarea, [contenteditable]")) {
    if (!typing(el)) continue;
    const value = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? "");
    if (value.trim()) return true;
  }
  return false;
}

let reloadWanted = false;

export function reloadWhenIdle(): boolean {
  if (unsentInput()) {
    reloadWanted = true;
    return false;
  }
  window.location.reload();
  return true;
}

function reloadIfWanted(): void {
  if (reloadWanted) reloadWhenIdle();
}

export async function registerWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register(new URL("./mobile-sw.js", document.baseURI), { scope: new URL("./", document.baseURI).pathname, updateViaCache: "none" });
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController) reloadWhenIdle();
    });
    window.addEventListener(PAGE_SHOWN_EVENT, reloadIfWanted);
    const check = () => void registration.update().catch(() => undefined);
    check();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        reloadIfWanted();
        check();
      }
    });
    if (!hadController) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        navigator.serviceWorker.addEventListener("controllerchange", done, { once: true });
        setTimeout(done, 4000);
      });
    }
    return registration;
  } catch {
    return null;
  }
}
