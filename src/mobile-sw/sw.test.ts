import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

const handlers = new Map<string, Handler>();
const store = new Map<string, Response>();
const cache = {
  put: vi.fn(async (request: Request | string, response: Response) => void store.set(typeof request === "string" ? request : request.url, response)),
  match: vi.fn(async (request: Request) => store.get(request.url)),
};
const cacheNames = ["blackshard-mobile-old-1", "other-app", "blackshard-mobile-0.0.0-test-test"];
const caches = { open: vi.fn(async () => cache), keys: vi.fn(async () => cacheNames), delete: vi.fn(async () => true) };
const windows: { focused: boolean; visibilityState: string; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> }[] = [];
const clients = { claim: vi.fn(async () => undefined), get: vi.fn(async () => undefined as unknown), matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => undefined) };
const registration = { scope: "https://phone.example/m/", showNotification: vi.fn(async () => undefined) };
const skipWaiting = vi.fn(async () => undefined);

function fire(name: string, event: Record<string, unknown>) {
  const waits: Promise<unknown>[] = [];
  let response: Promise<Response> | undefined;
  handlers.get(name)!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (response = p) });
  return { done: Promise.all(waits), response };
}

beforeAll(async () => {
  Object.assign(globalThis, { caches });
  Object.assign(self, { clients, registration, skipWaiting });
  vi.spyOn(self, "addEventListener").mockImplementation(((name: string, handler: Handler) => void handlers.set(name, handler)) as never);
  await import("./sw");
});

beforeEach(() => {
  store.clear();
  windows.length = 0;
  vi.clearAllMocks();
});

const origin = self.location.origin;

describe("the phone's service worker", () => {
  test("it takes over at once and drops only its own older caches", async () => {
    fire("install", {});
    expect(skipWaiting).toHaveBeenCalled();
    await fire("activate", {}).done;
    expect(caches.delete.mock.calls).toEqual([["blackshard-mobile-old-1"]]);
    expect(clients.claim).toHaveBeenCalled();
    fire("message", { data: "skip-waiting" });
    fire("message", { data: "other" });
    expect(skipWaiting).toHaveBeenCalledTimes(2);
  });

  test("pages load fresh and fall back to the cache offline; assets come from the cache first", async () => {
    const fetch = vi.fn(async () => new Response("<html>v2</html>", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const page = new Request(`${origin}/m/index.html`);
    const first = fire("fetch", { request: page }).response!;
    expect(await (await first).text()).toBe("<html>v2</html>");
    expect(cache.put).toHaveBeenCalled();
    fetch.mockRejectedValueOnce(new Error("offline"));
    store.set(page.url, new Response("<html>cached</html>"));
    expect(await (await fire("fetch", { request: page }).response!).text()).toBe("<html>cached</html>");
    fetch.mockRejectedValueOnce(new Error("offline"));
    store.clear();
    await expect(fire("fetch", { request: page }).response!).rejects.toThrow("offline");

    const asset = new Request(`${origin}/m/app.js`);
    store.set(asset.url, new Response("cached js"));
    expect(await (await fire("fetch", { request: asset }).response!).text()).toBe("cached js");
    store.clear();
    fetch.mockResolvedValueOnce(new Response("missing", { status: 404 }));
    expect((await fire("fetch", { request: asset }).response!).status).toBe(404);
    expect(cache.put).toHaveBeenCalledTimes(1);

    expect(fire("fetch", { request: new Request("https://elsewhere.example/x.js") }).response).toBeUndefined();
    expect(fire("fetch", { request: new Request(`${origin}/m/api`, { method: "POST" }) }).response).toBeUndefined();
  });

  test("a file is asked from the page through a port and served with its range", async () => {
    const page = { postMessage: vi.fn((message: { path: string; start: number; end: number | null }, [port]: MessagePort[]) => {
      if (message.path === "/missing") return port.postMessage({ error: "gone", status: "not_found" });
      if (message.path === "/secret") return port.postMessage({ error: "no", status: "forbidden" });
      port.postMessage({ head: { size: 10, start: message.start, end: 4, type: "audio/wav" } });
      port.postMessage({ chunk: new Uint8Array([1, 2, 3, 4]).buffer });
      port.postMessage({ done: true });
    }) };
    clients.get.mockResolvedValue(page);
    const request = new Request(`${origin}/m/__file/${encodeURIComponent("/Users/a b/x.wav")}`, { headers: { range: "bytes=0-" } });
    const response = await fire("fetch", { request, clientId: "c1" }).response!;
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-3/10");
    expect(response.headers.get("content-length")).toBe("4");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    const sent = page.postMessage.mock.calls[0][0];
    expect(sent).toEqual({ type: "blackshard-file", path: "/Users/a b/x.wav", start: 0, end: 2 * 1024 * 1024 - 1 });
    const whole = await fire("fetch", { request: new Request(`${origin}/m/__file/a`), clientId: "c1" }).response!;
    expect(whole.status).toBe(200);
    expect(page.postMessage.mock.calls[1][0].end).toBeNull();
    expect((await fire("fetch", { request: new Request(`${origin}/m/__file/%2Fmissing`), clientId: "c1" }).response!).status).toBe(404);
    expect((await fire("fetch", { request: new Request(`${origin}/m/__file/%2Fsecret`), clientId: "c1" }).response!).status).toBe(403);
    clients.get.mockResolvedValue(undefined);
    expect((await fire("fetch", { request: new Request(`${origin}/m/__file/a`), clientId: "c9" }).response!).status).toBe(503);
  });

  test("a push shows a notification only when the app isn't on screen", async () => {
    await fire("push", { data: { json: () => ({ title: "Deniz", body: "Yeni mesaj", page: "collective" }) } }).done;
    expect(registration.showNotification).toHaveBeenCalledWith("Deniz", expect.objectContaining({ body: "Yeni mesaj", tag: "collective", data: { page: "collective" }, icon: "https://phone.example/m/mobile/icon-192.png" }));
    await fire("push", { data: { json: () => { throw new Error("text"); }, text: () => "plain" } }).done;
    expect(registration.showNotification).toHaveBeenLastCalledWith("BlackShard", expect.objectContaining({ body: "plain", data: { page: "chat" } }));
    windows.push({ focused: true, visibilityState: "visible", postMessage: vi.fn(), focus: vi.fn() });
    await fire("push", { data: null }).done;
    expect(registration.showNotification).toHaveBeenCalledTimes(2);
  });

  test("tapping a notification opens its page in the open window or a new one", async () => {
    const close = vi.fn();
    await fire("notificationclick", { notification: { close, data: { page: "collective" } } }).done;
    expect(clients.openWindow).toHaveBeenCalledWith("https://phone.example/m/#open=collective");
    windows.push({ focused: false, visibilityState: "hidden", postMessage: vi.fn(), focus: vi.fn() });
    await fire("notificationclick", { notification: { close, data: null } }).done;
    expect(windows[0].postMessage).toHaveBeenCalledWith({ type: "blackshard-open", page: "chat" });
    expect(windows[0].focus).toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
  });
});
