import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { streamPair, type FakeStream } from "@/test/fake-stream";

import { Reader, sendBody, sendFrame, sendJson } from "./wire";

const PEER = "12D3KooWDpJ7As7BWAwRMfu1VU2WCqNjvq387JEYKDBj4kx6nXTN";
const CERTHASH = "uEiAkH5a4DPGKUuOBjYw0CgwjvcJCJMD2K_1aluKR_tpevQ";

type Desk = (header: Record<string, unknown>, reader: Reader, stream: FakeStream) => Promise<void>;

const net = vi.hoisted(() => ({
  desk: null as null | ((header: Record<string, unknown>, reader: unknown, stream: unknown) => Promise<void>),
  dialed: [] as string[],
  peerOf: (_addr: string): string => "",
  failing: new Set<string>(),
  closeListeners: [] as ((event: { detail: unknown }) => void)[],
  stopped: 0,
  connections: [] as { closed: boolean; status: string }[],
  created: 0,
  streams: [] as unknown[],
}));

vi.mock("libp2p", () => ({
  createLibp2p: vi.fn(async () => {
    net.created += 1;
    return {
      addEventListener: (_name: string, listener: (event: { detail: unknown }) => void) => net.closeListeners.push(listener),
      stop: async () => {
        net.stopped += 1;
      },
      dial: async (addr: { toString(): string }) => {
        const text = addr.toString();
        net.dialed.push(text);
        if ([...net.failing].some((f) => text.includes(f))) throw new Error("refused");
        const connection = {
          closed: false,
          status: "open",
          remotePeer: { toString: () => net.peerOf(text) },
          close: async () => {
            connection.closed = true;
            connection.status = "closed";
          },
          newStream: async () => {
            const [phone, desktop] = (await import("@/test/fake-stream")).streamPair();
            net.streams.push(phone);
            const { Reader: R } = await import("./wire");
            const reader = new R(desktop);
            void (async () => {
              const header = await reader.json<Record<string, unknown>>().catch(() => null);
              if (header && net.desk) await net.desk(header, reader, desktop);
            })();
            return phone;
          },
        };
        net.connections.push(connection);
        return connection;
      },
    };
  }),
}));
vi.mock("@libp2p/webrtc", () => ({ webRTC: () => "webrtc", webRTCDirect: () => "webrtc-direct" }));
vi.mock("@libp2p/circuit-relay-v2", () => ({ circuitRelayTransport: () => "relay" }));
vi.mock("@libp2p/websockets", () => ({ webSockets: () => "ws" }));
vi.mock("@chainsafe/libp2p-noise", () => ({ noise: () => "noise" }));
vi.mock("@chainsafe/libp2p-yamux", () => ({ yamux: () => "yamux" }));
vi.mock("@libp2p/identify", () => ({ identify: () => "identify" }));
vi.mock("@libp2p/crypto/keys", () => ({
  generateKeyPair: async () => ({ kind: "fresh" }),
  privateKeyToProtobuf: () => new Uint8Array([1, 2, 3]),
  privateKeyFromProtobuf: (bytes: Uint8Array) => {
    if (bytes[0] !== 1) throw new Error("bad key");
    return { kind: "stored" };
  },
}));

const link = await import("./link");
const { Link, RemoteError, forgetPairing, savePairing, storedPairing, storedPairings, ticketFrom } = link;

function setDesk(desk: Desk) {
  net.desk = desk as typeof net.desk;
}

const pairing = (profile = "p".repeat(32)) => ({ profile, name: "Deniz", peer: PEER, certhash: CERTHASH, port: 4100, ips: ["192.168.1.5", "fe80::1"], mode: "local" as const, keychain: true, relay: [] as string[], tunnel: null });

function b64url(text: string) {
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

beforeEach(() => {
  localStorage.clear();
  net.desk = null;
  net.dialed = [];
  net.failing = new Set();
  net.peerOf = () => PEER;
  net.closeListeners = [];
  net.connections = [];
  net.streams = [];
});

afterEach(() => vi.useRealTimers());

describe("pairing tickets and stored pairings", () => {
  test("a ticket is read from the link hash and anything malformed is refused", () => {
    const ticket = { v: 1, p: "x", n: "Deniz", k: PEER, c: CERTHASH, o: 4100, i: ["10.0.0.2"], t: "tok", m: "local" };
    expect(ticketFrom(`#p=${b64url(JSON.stringify(ticket))}`)).toEqual(ticket);
    expect(ticketFrom(`#open=chat&p=${b64url(JSON.stringify(ticket))}`)?.t).toBe("tok");
    expect(ticketFrom("#p=")).toBeNull();
    expect(ticketFrom("#nothing")).toBeNull();
    expect(ticketFrom(`#p=${b64url("not json")}`)).toBeNull();
    expect(ticketFrom(`#p=${b64url(JSON.stringify({ ...ticket, v: 2 }))}`)).toBeNull();
    expect(ticketFrom(`#p=${b64url(JSON.stringify({ ...ticket, t: "" }))}`)).toBeNull();
  });

  test("the active pairing comes first, other profiles stay listed and forgetting removes only one", () => {
    expect(storedPairing()).toBeNull();
    expect(storedPairings()).toEqual([]);
    savePairing(pairing("a".repeat(32)));
    savePairing(pairing("b".repeat(32)));
    expect(storedPairing()?.profile).toBe("b".repeat(32));
    expect(storedPairings().map((p) => p.profile[0])).toEqual(["b", "a"]);
    forgetPairing("b".repeat(32));
    expect(storedPairing()).toBeNull();
    expect(storedPairings().map((p) => p.profile[0])).toEqual(["a"]);
    savePairing(pairing("a".repeat(32)));
    forgetPairing("c".repeat(32));
    expect(storedPairing()?.profile).toBe("a".repeat(32));
    savePairing(null);
    expect(storedPairing()).toBeNull();
    localStorage.setItem("blackshard.mobile.pairing", "{broken");
    localStorage.setItem("blackshard.mobile.pairings", "{broken");
    expect(storedPairing()).toBeNull();
    expect(storedPairings()).toEqual([]);
  });

  test("a stored pairing that is missing from the list is still offered", () => {
    localStorage.setItem("blackshard.mobile.pairing", JSON.stringify(pairing("d".repeat(32))));
    expect(storedPairings().map((p) => p.profile)).toEqual(["d".repeat(32)]);
  });

  test("storage that throws reads as empty instead of breaking the page", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(storedPairing()).toBeNull();
    expect(() => savePairing(pairing())).not.toThrow();
  });
});

describe("the link to the desktop", () => {
  test("it dials every route at once, keeps the first answer and remembers the device key", async () => {
    setDesk(async (header, _reader, stream) => {
      await sendJson(stream, { ok: { desktop: "Mac", got: header.t } });
    });
    net.failing.add("192.168.1.5");
    const ticket = { v: 1, p: "x", n: "Deniz", k: PEER, c: CERTHASH, o: 4100, i: ["192.168.1.5", "fe80::1"], t: "tok", m: "managed" as const, r: ["/ip4/203.0.113.7/tcp/4001/p2p/12D3KooWDpJ7As7BWAwRMfu1VU2WCqNjvq387JEYKDBj4kx6nXTN", "not a multiaddr"], s: ["stun:stun.example:3478"], w: "tunnel.example" };
    const l = new Link(ticket);
    expect(l.target.stun).toEqual(["stun:stun.example:3478"]);
    const states: boolean[] = [];
    l.onStatus((up) => states.push(up));
    const hello = await l.pair("tok", "Phone");
    expect(hello).toEqual({ desktop: "Mac", got: "pair" });
    expect(net.dialed.some((a) => a.startsWith("/ip4/192.168.1.5/udp/4100/webrtc-direct/certhash/"))).toBe(true);
    expect(net.dialed.some((a) => a.startsWith("/ip6/fe80::1/udp/4100/webrtc-direct/certhash/"))).toBe(true);
    expect(net.dialed.some((a) => a.includes("/p2p-circuit/webrtc/p2p/"))).toBe(true);
    expect(net.dialed.some((a) => a.startsWith("/dns4/tunnel.example/tcp/443/wss/"))).toBe(true);
    expect(states).toEqual([true]);
    expect(localStorage.getItem("blackshard.mobile.key")).toBe("AQID");
    await l.hello();
    expect(net.created).toBeGreaterThan(0);
    const before = net.dialed.length;
    await l.accounts();
    expect(net.dialed.length).toBe(before, "an open connection is reused");
    net.closeListeners.forEach((fn) => fn({ detail: net.connections.find((c) => !c.closed) }));
    expect(states).toEqual([true, false]);
    await l.stop();
  });

  test("a peer that answers with the wrong identity or no route at all reads as unreachable", async () => {
    net.peerOf = () => "12D3KooWSomeoneElse";
    const l = new Link(pairing());
    await expect(l.hello()).rejects.toMatchObject({ code: "unreachable" });
    expect(net.connections.every((c) => c.closed)).toBe(true);
    const nowhere = new Link({ ...pairing(), ips: [], relay: [], tunnel: null });
    await expect(nowhere.hello()).rejects.toBeInstanceOf(RemoteError);
  });

  test("a stored device key that can't be read is replaced", async () => {
    localStorage.setItem("blackshard.mobile.key", btoa("\u0009\u0009"));
    setDesk(async (_h, _r, stream) => sendJson(stream, { ok: true }));
    await new Link(pairing()).hello();
    expect(localStorage.getItem("blackshard.mobile.key")).toBe("AQID");
  });

  test("every request kind sends its header and errors carry the desktop's code", async () => {
    const headers: Record<string, unknown>[] = [];
    setDesk(async (header, reader, stream) => {
      headers.push(header);
      if (header.t === "upload" || header.t === "stage") await reader.body();
      if (header.cmd === "fails") return sendJson(stream, { err: { code: "denied", message: "no" } });
      if (header.cmd === "bare") return sendJson(stream, { err: {} });
      if (header.cmd === "bytes") {
        await sendJson(stream, { bytes: 3 });
        return sendBody(stream, new Uint8Array([7, 8, 9]));
      }
      if (header.t === "stage") return sendJson(stream, { ok: { path: "/staging/a.wav" } });
      return sendJson(stream, { ok: { echoed: header.t } });
    });
    const l = new Link(pairing());
    await l.unlock("pw");
    await l.leave();
    await l.join("q".repeat(32), "pw");
    await l.push({ endpoint: "https://push.example", p256dh: "k", auth: "a" });
    expect(await l.call("profile_list")).toEqual({ echoed: "call" });
    const raw = (await l.call("bytes")) as ArrayBuffer;
    expect([...new Uint8Array(raw)]).toEqual([7, 8, 9]);
    expect(await l.upload("dna_add", new Uint8Array([1, 2]), { name: "x" })).toEqual({ echoed: "upload" });
    const progress: number[] = [];
    const file = new Blob([new Uint8Array(10)]);
    vi.spyOn(Blob.prototype, "slice").mockImplementation((start = 0, end = 10) => ({ arrayBuffer: async () => new Uint8Array(end - start).buffer }) as unknown as Blob);
    expect(await l.stage(file, "a.wav", (n) => progress.push(n))).toBe("/staging/a.wav");
    expect(progress).toEqual([10]);
    await expect(l.call("fails")).rejects.toMatchObject({ code: "denied", message: "no" });
    await expect(l.call("bare")).rejects.toMatchObject({ code: "unknown" });
    expect(headers.map((h) => h.t)).toEqual(["unlock", "leave", "join", "push", "call", "call", "upload", "stage", "call", "call"]);
    expect(headers[2]).toEqual({ t: "join", profile: "q".repeat(32), password: "pw" });
    expect(headers[4]).toMatchObject({ cmd: "profile_list", args: {} });
    expect(headers[6]).toMatchObject({ headers: { name: "x" } });
  });

  test("a file arrives as a head and its chunks, and cancelling aborts the stream", async () => {
    setDesk(async (header, _reader, stream) => {
      if (header.path === "/missing") return sendJson(stream, { err: { code: "not_found", message: "" } });
      await sendJson(stream, { ok: { size: 6, start: 0, end: 5, type: "audio/wav" } });
      if (header.path === "/slow") return;
      await sendFrame(stream, new Uint8Array([1, 2, 3]));
      await sendFrame(stream, new Uint8Array([4, 5, 6]));
      await sendFrame(stream, new Uint8Array(0));
    });
    const l = new Link(pairing());
    const heads: unknown[] = [];
    const chunks: number[][] = [];
    await l.file("/a.wav", 0, null, (h) => heads.push(h), (c) => chunks.push([...c]));
    expect(heads).toEqual([{ size: 6, start: 0, end: 5, type: "audio/wav" }]);
    expect(chunks).toEqual([[1, 2, 3], [4, 5, 6]]);
    await expect(l.file("/missing", 0, null, () => undefined, () => undefined)).rejects.toMatchObject({ code: "not_found" });
    const stop = new AbortController();
    const pending = l.file("/slow", 0, null, () => stop.abort(), () => undefined, stop.signal);
    await expect(pending).rejects.toBeTruthy();
    expect((net.streams.at(-1) as FakeStream).aborted).toBeInstanceOf(Error);
  });

  test("events are subscribed over one stream and unsubscribing tells the desktop", async () => {
    const frames: unknown[] = [];
    let events: FakeStream | null = null;
    setDesk(async (header, reader, stream) => {
      if (header.t !== "events") return sendJson(stream, { ok: true });
      events = stream;
      for (;;) {
        const frame = await reader.frame();
        if (!frame) return;
        frames.push(JSON.parse(new TextDecoder().decode(frame)));
      }
    });
    const l = new Link(pairing());
    const got: unknown[] = [];
    const offA = await l.subscribe("a", (p) => got.push(["a", p]));
    const offB = await l.subscribe("b", (p) => got.push(["b", p]));
    await l.subscribe("a", (p) => got.push(["a2", p]));
    await vi.waitFor(() => expect(events).not.toBeNull());
    await vi.waitFor(() => expect(frames).toContainEqual({ on: "b" }));
    const opened = net.streams.length;
    await sendJson(events!, { e: "a", p: 1 });
    await sendFrame(events!, new TextEncoder().encode("not json"));
    await sendJson(events!, { e: "b", p: 2 });
    await vi.waitFor(() => expect(got).toEqual([["a", 1], ["a2", 1], ["b", 2]]));
    expect(net.streams.length).toBe(opened);
    offB();
    await vi.waitFor(() => expect(frames).toContainEqual({ off: "b" }));
    offA();
    expect(frames).not.toContainEqual({ off: "a" });
    offB();
  });

  test("two subscriptions made at once share one event stream", async () => {
    const opened: string[] = [];
    setDesk(async (header, reader) => {
      opened.push(String(header.t));
      for (;;) if (!(await reader.frame())) return;
    });
    const l = new Link(pairing());
    await Promise.all([l.subscribe("a", () => undefined), l.subscribe("b", () => undefined)]);
    await vi.waitFor(() => expect(opened.length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(opened.filter((t) => t === "events")).toHaveLength(1);
  });

  test("connecting twice at once dials once", async () => {
    setDesk(async (_h, _r, stream) => sendJson(stream, { ok: true }));
    const l = new Link(pairing());
    const [a, b] = await Promise.all([l.connect(), l.connect()]);
    expect(a).toBe(b);
    expect(net.dialed.length).toBe(2);
  });
});
