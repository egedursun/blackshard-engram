export {};

declare const self: ServiceWorkerGlobalScope;
declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;

const CACHE = `blackshard-mobile-${__APP_VERSION__}-${__BUILD_ID__}`;
const RANGE_WINDOW = 2 * 1024 * 1024;

self.addEventListener("install", () => {
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("blackshard-mobile-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") void self.skipWaiting();
});

async function fresh(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  try {
    const response = request.mode === "navigate" ? await fetch(request.url, { cache: "no-cache", credentials: "same-origin" }) : await fetch(request, { cache: "no-cache" });
    if (response.ok) void cache.put(request, response.clone());
    return response;
  } catch {
    const hit = await cache.match(request, { ignoreSearch: request.mode === "navigate" });
    if (hit) return hit;
    throw new Error("offline");
  }
}

async function kept(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) void cache.put(request, response.clone());
  return response;
}

async function file(event: FetchEvent): Promise<Response> {
  const url = new URL(event.request.url);
  const marker = url.pathname.indexOf("/__file/");
  const path = decodeURIComponent(url.pathname.slice(marker + "/__file/".length));
  const range = /bytes=(\d*)-(\d*)/.exec(event.request.headers.get("range") ?? "");
  const start = range?.[1] ? Number(range[1]) : 0;
  const asked = range?.[2] ? Number(range[2]) : null;
  const end = range ? Math.min(asked ?? Number.MAX_SAFE_INTEGER, start + RANGE_WINDOW - 1) : null;
  const client = (await self.clients.get(event.clientId)) ?? (await self.clients.matchAll({ type: "window" }))[0];
  if (!client) return new Response(null, { status: 503 });
  const channel = new MessageChannel();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      channel.port1.postMessage("cancel");
    },
  });
  return new Promise<Response>((resolve) => {
    channel.port1.onmessage = ({ data }) => {
      if (data.head) {
        const head = data.head as { size: number; start: number; end: number; type: string };
        const headers: Record<string, string> = { "Content-Type": head.type, "Accept-Ranges": "bytes", "Content-Length": String(head.end - head.start), "Cache-Control": "no-store" };
        if (range) headers["Content-Range"] = `bytes ${head.start}-${Math.max(head.start, head.end - 1)}/${head.size}`;
        resolve(new Response(body, { status: range ? 206 : 200, headers }));
      } else if (data.chunk) {
        controller?.enqueue(new Uint8Array(data.chunk as ArrayBuffer));
      } else if (data.done) {
        controller?.close();
      } else if (data.error) {
        resolve(new Response(null, { status: data.status === "forbidden" ? 403 : 404 }));
        try {
          controller?.error(new Error(String(data.error)));
        } catch {
          return;
        }
      }
    };
    client.postMessage({ type: "blackshard-file", path, start, end }, [channel.port2]);
  });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/__file/")) {
    event.respondWith(file(event));
    return;
  }
  if (event.request.method !== "GET") return;
  event.respondWith(event.request.mode === "navigate" || url.pathname.endsWith(".html") ? fresh(event.request) : kept(event.request));
});
self.addEventListener("push", (event) => {
  let data: { title?: string; body?: string; page?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (windows.some((client) => client.focused && client.visibilityState === "visible")) return;
      await self.registration.showNotification(data.title || "BlackShard", {
        body: data.body ?? "",
        icon: new URL("./mobile/icon-192.png", self.registration.scope).toString(),
        badge: new URL("./mobile/icon-192.png", self.registration.scope).toString(),
        tag: data.page ?? "blackshard",
        data: { page: data.page ?? "chat" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const page = String((event.notification.data as { page?: string } | null)?.page ?? "chat");
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows[0];
      if (open) {
        open.postMessage({ type: "blackshard-open", page });
        await open.focus();
        return;
      }
      await self.clients.openWindow(new URL(`./#open=${encodeURIComponent(page)}`, self.registration.scope).toString());
    })(),
  );
});
