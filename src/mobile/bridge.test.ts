import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { OPEN_PAGE_EVENT, OPEN_PAGE_KEY, PAGE_SHOWN_EVENT } from "@/lib/open-page";

import { fileUrlFor, listenForPages, registerWorker, reloadWhenIdle, serveFiles } from "./bridge";
import { RemoteError, type Link } from "./link";
import { allow, markAsked, pushSupported, register, shouldAsk } from "./push";
import { watchSafeArea } from "./safe-area";

type Listener = (event: MessageEvent) => void;

function fakeWorker() {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const worker = {
    controller: null as unknown,
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
    },
    removeEventListener: (name: string, fn: (event: unknown) => void) => listeners.get(name)?.delete(fn),
    emit: (name: string, event: unknown) => [...(listeners.get(name) ?? [])].forEach((fn) => fn(event)),
    count: (name: string) => listeners.get(name)?.size ?? 0,
    register: vi.fn(),
    ready: Promise.resolve(null as unknown),
  };
  Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
  return worker;
}

function port() {
  return { posted: [] as unknown[], postMessage(message: unknown) { this.posted.push(message); }, onmessage: null as null | ((m: { data: unknown }) => void) };
}

const reload = vi.fn();

beforeEach(() => {
  Object.defineProperty(window, "location", { value: { ...window.location, reload, hash: "", pathname: "/m/", search: "" }, configurable: true, writable: true });
  reload.mockReset();
  document.body.innerHTML = "";
  localStorage.clear();
});

afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  vi.useRealTimers();
});

describe("files from the desktop go to the service worker through a port", () => {
  test("a file request streams the head, the chunks and the end; errors carry the remote code", async () => {
    const worker = fakeWorker();
    const file = vi.fn(async (path: string, _start: number, _end: number | null, onHead: (h: unknown) => void, onChunk: (c: Uint8Array) => void) => {
      if (path === "/bad") throw new RemoteError("not_found", "gone");
      if (path === "/odd") throw "plain";
      onHead({ size: 2 });
      onChunk(new Uint8Array([1, 2]));
    });
    const stop = serveFiles({ file } as unknown as Link);
    expect(worker.count("message")).toBe(1);
    const ok = port();
    worker.emit("message", { data: { type: "blackshard-file", path: "/a", start: 0, end: null }, ports: [ok] });
    await vi.waitFor(() => expect(ok.posted.at(-1)).toEqual({ done: true }));
    expect(ok.posted[0]).toEqual({ head: { size: 2 } });
    expect(new Uint8Array((ok.posted[1] as { chunk: ArrayBuffer }).chunk)).toEqual(new Uint8Array([1, 2]));
    const bad = port();
    worker.emit("message", { data: { type: "blackshard-file", path: "/bad" }, ports: [bad] });
    await vi.waitFor(() => expect(bad.posted).toEqual([{ error: "gone", status: "not_found" }]));
    const odd = port();
    worker.emit("message", { data: { type: "blackshard-file", path: "/odd" }, ports: [odd] });
    await vi.waitFor(() => expect(odd.posted).toEqual([{ error: "plain", status: "unknown" }]));
    worker.emit("message", { data: { type: "other" }, ports: [port()] });
    worker.emit("message", { data: null, ports: [] });
    expect(file).toHaveBeenCalledTimes(3);
    stop();
    expect(worker.count("message")).toBe(0);
  });

  test("cancelling from the worker stops chunks and swallows the abort", async () => {
    const worker = fakeWorker();
    let signal: AbortSignal | undefined;
    let push: ((c: Uint8Array) => void) | undefined;
    let fail: ((e: Error) => void) | undefined;
    const file = vi.fn((_p: string, _s: number, _e: number | null, _h: unknown, onChunk: (c: Uint8Array) => void, s?: AbortSignal) => {
      signal = s;
      push = onChunk;
      return new Promise<void>((_, reject) => (fail = reject));
    });
    serveFiles({ file } as unknown as Link);
    const p = port();
    worker.emit("message", { data: { type: "blackshard-file", path: "/a" }, ports: [p] });
    p.onmessage?.({ data: "cancel" });
    expect(signal?.aborted).toBe(true);
    push?.(new Uint8Array([1]));
    fail?.(new Error("cancelled"));
    await Promise.resolve();
    await Promise.resolve();
    expect(p.posted).toEqual([]);
  });

  test("without a service worker nothing is wired", () => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    expect(serveFiles({} as Link)()).toBeUndefined();
    expect(listenForPages()()).toBeUndefined();
  });
});

describe("pages opened from a notification", () => {
  test("the hash names a page once and the worker can name one later", () => {
    const replace = vi.spyOn(history, "replaceState");
    window.location.hash = "#open=collective";
    const worker = fakeWorker();
    const stop = listenForPages();
    expect(sessionStorage.getItem(OPEN_PAGE_KEY)).toBe("collective");
    expect(replace).toHaveBeenCalledWith(null, "", "/m/");
    const opened: unknown[] = [];
    const onOpen = (event: Event) => opened.push((event as CustomEvent).detail);
    window.addEventListener(OPEN_PAGE_EVENT, onOpen);
    worker.emit("message", { data: { type: "blackshard-open", page: "chat" } });
    worker.emit("message", { data: { type: "blackshard-open" } });
    expect(opened).toEqual(["chat"]);
    stop();
    window.removeEventListener(OPEN_PAGE_EVENT, onOpen);
  });

  test("a file url is relative to the page and escapes the path", () => {
    expect(fileUrlFor("/Users/a b/ç.wav")).toMatch(/\/__file\/%2FUsers%2Fa%20b%2F%C3%A7\.wav$/);
  });
});

describe("updates wait for unsent typing", () => {
  test("typing holds the reload until the page is shown again", () => {
    const input = document.createElement("input");
    input.type = "text";
    input.value = "half a message";
    document.body.appendChild(input);
    expect(reloadWhenIdle()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    input.value = "";
    const area = document.createElement("textarea");
    area.readOnly = true;
    area.value = "read only";
    document.body.appendChild(area);
    const check = document.createElement("input");
    check.type = "checkbox";
    document.body.appendChild(check);
    expect(reloadWhenIdle()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("an editable element with text or focus counts as typing", () => {
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    Object.defineProperty(editable, "isContentEditable", { value: true });
    editable.textContent = "draft";
    document.body.appendChild(editable);
    expect(reloadWhenIdle()).toBe(false);
    const field = document.createElement("textarea");
    document.body.innerHTML = "";
    document.body.appendChild(field);
    field.focus();
    expect(reloadWhenIdle()).toBe(false);
  });

  test("the worker registers, waits for its first controller and reloads on a later update", async () => {
    vi.useFakeTimers();
    const worker = fakeWorker();
    const update = vi.fn(async () => undefined);
    worker.register.mockResolvedValue({ update });
    const registered = registerWorker();
    await vi.advanceTimersByTimeAsync(0);
    worker.emit("controllerchange", {});
    expect(await registered).toEqual({ update });
    expect(worker.register).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ updateViaCache: "none" }));
    expect(reload).not.toHaveBeenCalled();

    worker.controller = {};
    const second = registerWorker();
    await vi.advanceTimersByTimeAsync(0);
    expect(await second).toBeTruthy();
    worker.emit("controllerchange", {});
    expect(reload).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(update.mock.calls.length).toBeGreaterThanOrEqual(3);
    window.dispatchEvent(new Event(PAGE_SHOWN_EVENT));
  });

  test("a worker that never takes control still lets the page start, and a failed register is ignored", async () => {
    vi.useFakeTimers();
    const worker = fakeWorker();
    worker.register.mockResolvedValue({ update: async () => undefined });
    const registered = registerWorker();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await registered).toBeTruthy();
    worker.register.mockRejectedValue(new Error("blocked"));
    expect(await registerWorker()).toBeNull();
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    expect(await registerWorker()).toBeNull();
  });
});

describe("push notifications", () => {
  function withPush(permission: NotificationPermission, existing: unknown = null) {
    const subscribe = vi.fn(async () => ({ toJSON: () => ({ endpoint: "https://push.example/1", keys: { p256dh: "pk", auth: "au" } }) }));
    const pushManager = { getSubscription: vi.fn(async () => existing), subscribe };
    const worker = fakeWorker();
    worker.ready = Promise.resolve({ pushManager });
    Object.defineProperty(window, "PushManager", { value: class {}, configurable: true });
    const requestPermission = vi.fn(async () => permission);
    Object.defineProperty(window, "Notification", { value: { permission, requestPermission }, configurable: true });
    return { subscribe, requestPermission };
  }

  afterEach(() => {
    delete (window as { PushManager?: unknown }).PushManager;
    delete (window as { Notification?: unknown }).Notification;
  });

  test("the phone asks once, subscribes with the desktop's key and registers the subscription", async () => {
    const { subscribe } = withPush("default");
    expect(pushSupported()).toBe(true);
    expect(shouldAsk()).toBe(true);
    markAsked();
    expect(shouldAsk()).toBe(false);
    const linkPush = vi.fn(async () => undefined);
    expect(await allow({ push: linkPush } as unknown as Link, "AQID")).toBe(false);
    withPush("granted");
    expect(await allow({ push: linkPush } as unknown as Link, "AQID")).toBe(true);
    expect(linkPush).toHaveBeenCalledWith({ endpoint: "https://push.example/1", p256dh: "pk", auth: "au" });
    expect(subscribe).not.toHaveBeenCalled();
    expect(await register({ push: linkPush } as unknown as Link, null)).toBe(false);
  });

  test("a subscription made for another desktop key is replaced, a matching one is kept", async () => {
    const unsubscribe = vi.fn(async () => true);
    const stale = { options: { applicationServerKey: new Uint8Array([9, 9, 9]).buffer }, unsubscribe, toJSON: () => ({}) };
    const { subscribe } = withPush("granted", stale);
    const linkPush = vi.fn(async () => undefined);
    expect(await register({ push: linkPush } as unknown as Link, "AQID")).toBe(true);
    expect(unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    const current = { options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer }, unsubscribe: vi.fn(), toJSON: () => ({ endpoint: "e" }) };
    withPush("granted", current);
    expect(await register({ push: linkPush } as unknown as Link, "AQID")).toBe(false);
    expect(current.unsubscribe).not.toHaveBeenCalled();
  });

  test("without push support nothing is asked", async () => {
    expect(pushSupported()).toBe(false);
    expect(shouldAsk()).toBe(false);
    expect(await allow({} as Link, "AQID")).toBe(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => markAsked()).not.toThrow();
  });
});

describe("safe areas on a home-screen iPhone", () => {
  function screen(width: number, height: number, inner: [number, number], standalone: boolean) {
    Object.defineProperty(window, "screen", { value: { width, height }, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: inner[0], configurable: true });
    Object.defineProperty(window, "innerHeight", { value: inner[1], configurable: true });
    Object.defineProperty(navigator, "standalone", { value: standalone, configurable: true });
  }
  const style = () => document.documentElement.style;

  test("a notched phone under the bars gets the island and home indicator, a browser tab gets nothing", () => {
    screen(390, 844, [390, 844], true);
    watchSafeArea();
    expect(style().getPropertyValue("--safe-top")).toBe("82px");
    expect(style().getPropertyValue("--safe-bottom")).toBe("34px");
    screen(375, 667, [375, 667], true);
    window.dispatchEvent(new Event("resize"));
    expect(style().getPropertyValue("--safe-top")).toBe("40px");
    expect(style().getPropertyValue("--safe-bottom")).toBe("0px");
    screen(844, 390, [844, 390], true);
    window.dispatchEvent(new Event("orientationchange"));
    expect(style().getPropertyValue("--safe-top")).toBe("0px");
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ height: 47 } as DOMRect);
    screen(390, 844, [390, 844], true);
    window.dispatchEvent(new Event("resize"));
    expect(style().getPropertyValue("--safe-top")).toBe("67px");
    screen(390, 844, [390, 700], false);
    window.dispatchEvent(new Event("resize"));
    expect(style().getPropertyValue("--safe-top")).toBe("");
  });
});
