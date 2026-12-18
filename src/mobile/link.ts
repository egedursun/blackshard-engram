import { createLibp2p, type Libp2p } from "libp2p";
import { webRTCDirect } from "@libp2p/webrtc";
import { generateKeyPair, privateKeyFromProtobuf, privateKeyToProtobuf } from "@libp2p/crypto/keys";
import { multiaddr, type Multiaddr } from "@multiformats/multiaddr";
import type { Connection, PrivateKey, Stream } from "@libp2p/interface";

import { Reader, sendBlob, sendBody, sendJson } from "./wire";

const PROTOCOL = "/blackshard/mobile/1";
const KEY_STORE = "blackshard.mobile.key";
const PAIRING_STORE = "blackshard.mobile.pairing";
const DIAL_TIMEOUT_MS = 12_000;
const MAX_STREAMS = 1024;

export type Mode = "local" | "managed";

export interface Pairing {
  profile: string;
  name: string;
  peer: string;
  certhash: string;
  port: number;
  ips: string[];
  mode: Mode;
  keychain: boolean;
}

export interface Ticket {
  v: number;
  p: string;
  n: string;
  k: string;
  c: string;
  o: number;
  i: string[];
  t: string;
  m: Mode;
}

export interface Hello {
  desktop: string;
  profile: string;
  name: string;
  language: string;
  locked: boolean;
  keychain: boolean;
  mode: Mode;
  port: number;
  ips: string[];
  vapid?: string | null;
}

export class RemoteError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "RemoteError";
    this.code = code;
  }
}

function fromBase64(text: string): Uint8Array {
  const normal = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normal + "=".repeat((4 - (normal.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function readStore(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function writeStore(name: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    return;
  }
}

export function ticketFrom(hash: string): Ticket | null {
  const match = /[#&]p=([A-Za-z0-9_-]+)/.exec(hash);
  if (!match) return null;
  try {
    const ticket = JSON.parse(new TextDecoder().decode(fromBase64(match[1]))) as Ticket;
    return ticket.v === 1 && ticket.k && ticket.c && ticket.t ? ticket : null;
  } catch {
    return null;
  }
}

export function storedPairing(): Pairing | null {
  const raw = readStore(PAIRING_STORE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Pairing;
  } catch {
    return null;
  }
}

export function savePairing(pairing: Pairing | null): void {
  writeStore(PAIRING_STORE, pairing ? JSON.stringify(pairing) : null);
}

async function deviceKey(): Promise<PrivateKey> {
  const raw = readStore(KEY_STORE);
  if (raw) {
    try {
      return privateKeyFromProtobuf(fromBase64(raw));
    } catch {
      writeStore(KEY_STORE, null);
    }
  }
  const key = await generateKeyPair("Ed25519");
  writeStore(KEY_STORE, toBase64(privateKeyToProtobuf(key)));
  return key;
}

function addresses(pairing: Pick<Pairing, "ips" | "port" | "certhash">): Multiaddr[] {
  return pairing.ips.map((ip) => multiaddr(`/${ip.includes(":") ? "ip6" : "ip4"}/${ip}/udp/${pairing.port}/webrtc-direct/certhash/${pairing.certhash}`));
}

async function race(node: Libp2p, targets: Multiaddr[], peer: string): Promise<Connection> {
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(DIAL_TIMEOUT_MS)]);
  const attempts = targets.map(async (target) => {
    const connection = await node.dial(target, { signal });
    if (connection.remotePeer.toString() !== peer) {
      await connection.close().catch(() => undefined);
      throw new RemoteError("identity", "");
    }
    return connection;
  });
  try {
    const winner = await Promise.any(attempts);
    stop.abort();
    void Promise.allSettled(attempts).then((all) => {
      for (const result of all) if (result.status === "fulfilled" && result.value !== winner) void result.value.close().catch(() => undefined);
    });
    return winner;
  } catch {
    throw new RemoteError("unreachable", "");
  }
}

interface Reply<T> {
  ok?: T;
  bytes?: number;
  err?: { code?: string; message?: string };
}

type Handler = (payload: unknown) => void;

export class Link {
  private node: Libp2p | null = null;
  private connection: Connection | null = null;
  private connecting: Promise<Connection> | null = null;
  private readonly handlers = new Map<string, Set<Handler>>();
  private events: Stream | null = null;
  private readonly listeners = new Set<(up: boolean) => void>();

  constructor(private pairing: Pairing | Ticket) {}

  get target(): Pick<Pairing, "ips" | "port" | "certhash" | "peer"> {
    const p = this.pairing;
    return "k" in p ? { ips: p.i, port: p.o, certhash: p.c, peer: p.k } : p;
  }

  onStatus(listener: (up: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private status(up: boolean): void {
    for (const listener of this.listeners) listener(up);
  }

  private async start(): Promise<Libp2p> {
    if (this.node) return this.node;
    const node = await createLibp2p({
      privateKey: await deviceKey(),
      transports: [webRTCDirect({ dataChannel: { maxMessageSize: 8192 } })],
      connectionGater: { denyDialMultiaddr: () => false },
    });
    node.addEventListener("connection:close", (event) => {
      if (event.detail === this.connection) {
        this.connection = null;
        this.events = null;
        this.status(false);
      }
    });
    this.node = node;
    return node;
  }

  async connect(): Promise<Connection> {
    if (this.connection && this.connection.status === "open") return this.connection;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const node = await this.start();
      const targets = addresses(this.target);
      if (targets.length === 0) throw new RemoteError("unreachable", "");
      const connection = await race(node, targets, this.target.peer);
      this.connection = connection;
      this.status(true);
      if (this.handlers.size > 0) void this.openEvents();
      return connection;
    })().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async open(): Promise<Stream> {
    const connection = await this.connect();
    return connection.newStream(PROTOCOL, { maxOutboundStreams: MAX_STREAMS });
  }

  private async exchange<T>(header: Record<string, unknown>, body?: Uint8Array | Blob, onProgress?: (sent: number) => void): Promise<T | Uint8Array> {
    const stream = await this.open();
    try {
      await sendJson(stream, header);
      if (body instanceof Blob) await sendBlob(stream, body, onProgress);
      else if (body) await sendBody(stream, body);
      const reader = new Reader(stream);
      const reply = await reader.json<Reply<T>>();
      if (reply.err) throw new RemoteError(reply.err.code ?? "unknown", reply.err.message ?? "");
      if (reply.bytes !== undefined) return reader.body();
      return reply.ok as T;
    } finally {
      void stream.close().catch(() => undefined);
    }
  }

  hello(): Promise<Hello> {
    return this.exchange<Hello>({ t: "hello" }) as Promise<Hello>;
  }

  pair(token: string, name: string): Promise<Hello> {
    return this.exchange<Hello>({ t: "pair", token, name }) as Promise<Hello>;
  }

  unlock(password: string): Promise<Hello> {
    return this.exchange<Hello>({ t: "unlock", password }) as Promise<Hello>;
  }

  push(subscription: { endpoint: string; p256dh: string; auth: string }): Promise<unknown> {
    return this.exchange({ t: "push", ...subscription });
  }

  async call(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
    const result = await this.exchange({ t: "call", cmd, args: args ?? {} });
    return result instanceof Uint8Array ? result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) : result;
  }

  async upload(cmd: string, bytes: Uint8Array, headers?: Record<string, string>): Promise<unknown> {
    const result = await this.exchange({ t: "upload", cmd, headers: headers ?? {} }, bytes);
    return result instanceof Uint8Array ? result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) : result;
  }

  async stage(file: Blob, name: string, onProgress?: (sent: number) => void): Promise<string> {
    const result = (await this.exchange<{ path: string }>({ t: "stage", name }, file, onProgress)) as { path: string };
    return result.path;
  }

  async file(path: string, start: number, end: number | null, onHead: (head: { size: number; start: number; end: number; type: string }) => void, onChunk: (chunk: Uint8Array) => void): Promise<void> {
    const stream = await this.open();
    try {
      await sendJson(stream, { t: "file", path, start, end });
      const reader = new Reader(stream);
      const reply = await reader.json<Reply<{ size: number; start: number; end: number; type: string }>>();
      if (reply.err) throw new RemoteError(reply.err.code ?? "unknown", reply.err.message ?? "");
      if (reply.ok) onHead(reply.ok);
      await reader.body(onChunk);
    } finally {
      void stream.close().catch(() => undefined);
    }
  }

  private async openEvents(): Promise<void> {
    if (this.events) return;
    const stream = await this.open();
    this.events = stream;
    await sendJson(stream, { t: "events" });
    for (const name of this.handlers.keys()) await sendJson(stream, { on: name });
    const reader = new Reader(stream);
    void (async () => {
      for (;;) {
        const frame = await reader.frame().catch(() => null);
        if (!frame) break;
        try {
          const message = JSON.parse(new TextDecoder().decode(frame)) as { e: string; p: unknown };
          for (const handler of this.handlers.get(message.e) ?? []) handler(message.p);
        } catch {
          continue;
        }
      }
      if (this.events === stream) this.events = null;
    })();
  }

  async subscribe(event: string, handler: Handler): Promise<() => void> {
    let set = this.handlers.get(event);
    const first = !set;
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    if (this.events && first) await sendJson(this.events, { on: event }).catch(() => undefined);
    else if (!this.events) void this.openEvents().catch(() => undefined);
    return () => {
      const current = this.handlers.get(event);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(event);
        if (this.events) void sendJson(this.events, { off: event }).catch(() => undefined);
      }
    };
  }

  async stop(): Promise<void> {
    await this.node?.stop();
    this.node = null;
    this.connection = null;
    this.events = null;
  }
}
