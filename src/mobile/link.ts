import { createLibp2p, type Libp2p } from "libp2p";
import { webRTC, webRTCDirect } from "@libp2p/webrtc";
import { circuitRelayTransport } from "@libp2p/circuit-relay-v2";
import { webSockets } from "@libp2p/websockets";
import { noise } from "@chainsafe/libp2p-noise";
import { yamux } from "@chainsafe/libp2p-yamux";
import { identify } from "@libp2p/identify";
import { generateKeyPair, privateKeyFromProtobuf, privateKeyToProtobuf } from "@libp2p/crypto/keys";
import { multiaddr, type Multiaddr } from "@multiformats/multiaddr";
import type { Connection, PrivateKey, Stream } from "@libp2p/interface";

import { Reader, sendBlob, sendBody, sendJson } from "./wire";

const PROTOCOL = "/blackshard/mobile/1";
const KEY_STORE = "blackshard.mobile.key";
const PAIRING_STORE = "blackshard.mobile.pairing";
const PAIRINGS_STORE = "blackshard.mobile.pairings";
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
  relay?: string[];
  stun?: string[];
  collective?: string | null;
  tunnel?: string | null;
}

export interface Ticket {
  v: number;
  p?: string;
  n?: string;
  k: string;
  c: string;
  o: number;
  i: string[];
  t: string;
  m: Mode;
  r?: string[];
  s?: string[];
  x?: string;
  w?: string;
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
  relay?: string[];
  stun?: string[];
  collective?: string | null;
  tunnel?: string | null;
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

const CHUNK = 7;
const WIDTHS = [0, 3, 5, 8, 10, 13, 15, 17];
const MANAGED = 1;
const P2P = [0xa5, 0x03];
const CERTHASH = [0xd2, 0x03];
const IP4 = 0x04;
const IP6 = 0x29;

function undigits(text: string): Uint8Array | null {
  const out: number[] = [];
  for (let at = 0; at < text.length; ) {
    const width = Math.min(WIDTHS[CHUNK], text.length - at);
    const count = WIDTHS.indexOf(width);
    if (count <= 0) return null;
    let value = BigInt(text.slice(at, at + width));
    if (value >> BigInt(8 * count) !== 0n) return null;
    const chunk: number[] = [];
    for (let i = 0; i < count; i++) {
      chunk.unshift(Number(value & 0xffn));
      value >>= 8n;
    }
    out.push(...chunk);
    at += width;
  }
  return Uint8Array.from(out);
}

function component(head: number[], bytes: Uint8Array, sized: boolean): string {
  const value = multiaddr(Uint8Array.from([...head, ...(sized ? [bytes.length] : []), ...bytes])).getComponents()[0]?.value;
  if (!value) throw new Error("empty");
  return value;
}

class Fields {
  private at = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get done(): boolean {
    return this.at === this.bytes.length;
  }

  take(count: number): Uint8Array {
    if (this.at + count > this.bytes.length) throw new Error("short");
    const out = this.bytes.subarray(this.at, this.at + count);
    this.at += count;
    return out;
  }

  field(): Uint8Array {
    return this.take(this.take(1)[0]);
  }

  fields(): Uint8Array[] {
    return Array.from({ length: this.take(1)[0] }, () => this.field());
  }

  text(): string {
    return new TextDecoder("utf-8", { fatal: true }).decode(this.field());
  }
}

function compactTicket(code: string): Ticket | null {
  const bytes = undigits(code);
  if (!bytes) return null;
  try {
    const read = new Fields(bytes);
    const flags = read.take(1)[0];
    const peer = read.field();
    const certhash = read.field();
    const [high, low] = read.take(2);
    const port = (high << 8) | low;
    const token = toBase64(read.field()).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const ips = read.fields().map((ip) => {
      if (ip.length !== 4 && ip.length !== 16) throw new Error("ip");
      return component([ip.length === 4 ? IP4 : IP6], ip, false);
    });
    const relays = read.fields().map((relay) => multiaddr(relay).toString());
    const stun = read.fields().map((s) => new TextDecoder("utf-8", { fatal: true }).decode(s));
    const collective = read.text();
    const tunnel = read.text();
    if (!read.done || peer.length === 0 || certhash.length === 0 || token.length === 0) return null;
    return {
      v: 2,
      k: component(P2P, peer, true),
      c: component(CERTHASH, certhash, true),
      o: port,
      i: ips,
      t: token,
      m: flags & MANAGED ? "managed" : "local",
      ...(relays.length > 0 && { r: relays }),
      ...(stun.length > 0 && { s: stun }),
      ...(collective && { x: collective }),
      ...(tunnel && { w: tunnel }),
    };
  } catch {
    return null;
  }
}

export function ticketFrom(hash: string): Ticket | null {
  const compact = /#2(\d+)$/.exec(hash.trim());
  if (compact) return compactTicket(compact[1]);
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

export function storedPairings(): Pairing[] {
  const raw = readStore(PAIRINGS_STORE);
  let list: Pairing[] = [];
  try {
    list = raw ? (JSON.parse(raw) as Pairing[]) : [];
  } catch {
    list = [];
  }
  const active = storedPairing();
  if (active && !list.some((p) => p.profile === active.profile)) list = [active, ...list];
  return list;
}

export function savePairing(pairing: Pairing | null): void {
  writeStore(PAIRING_STORE, pairing ? JSON.stringify(pairing) : null);
  if (!pairing) return;
  const others = storedPairings().filter((p) => p.profile !== pairing.profile);
  writeStore(PAIRINGS_STORE, JSON.stringify([pairing, ...others]));
}

export function forgetPairing(profile: string): void {
  writeStore(PAIRINGS_STORE, JSON.stringify(storedPairings().filter((p) => p.profile !== profile)));
  if (storedPairing()?.profile === profile) writeStore(PAIRING_STORE, null);
}

export interface Account {
  profile: string;
  name: string;
  photo: string | null;
  paired: boolean;
  locked: boolean;
  current: boolean;
}

export interface Joined {
  peer: string;
  certhash: string;
  hello: Hello;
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

type Target = Pick<Pairing, "ips" | "port" | "certhash" | "peer" | "relay" | "stun" | "tunnel">;

function addresses(target: Target): Multiaddr[] {
  const direct = target.ips.map((ip) => multiaddr(`/${ip.includes(":") ? "ip6" : "ip4"}/${ip}/udp/${target.port}/webrtc-direct/certhash/${target.certhash}`));
  const relayed = (target.relay ?? []).flatMap((relay) => {
    try {
      return [multiaddr(`${relay}/p2p-circuit/webrtc/p2p/${target.peer}`)];
    } catch {
      return [];
    }
  });
  const tunneled = target.tunnel ? [multiaddr(`/dns4/${target.tunnel}/tcp/443/wss/p2p/${target.peer}`)] : [];
  return [...direct, ...relayed, ...tunneled];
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

const ZIPPED = typeof DecompressionStream !== "undefined";

async function unzipJson(bytes: Uint8Array): Promise<unknown> {
  const plain = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(plain).text());
}

interface Reply<T> {
  ok?: T;
  bytes?: number;
  zipped?: number;
  err?: { code?: string; message?: string };
}

type Handler = (payload: unknown) => void;

export class Link {
  private node: Libp2p | null = null;
  private connection: Connection | null = null;
  private connecting: Promise<Connection> | null = null;
  private readonly handlers = new Map<string, Set<Handler>>();
  private events: Stream | null = null;
  private eventsOpening: Promise<void> | null = null;
  private readonly listeners = new Set<(up: boolean) => void>();

  constructor(private pairing: Pairing | Ticket) {}

  get target(): Target {
    const p = this.pairing;
    return "k" in p ? { ips: p.i, port: p.o, certhash: p.c, peer: p.k, relay: p.r ?? [], stun: p.s ?? [], tunnel: p.w ?? null } : p;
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
    const dataChannel = { maxMessageSize: 8192 };
    const iceServers = (this.target.stun ?? []).map((urls) => ({ urls }));
    const node = await createLibp2p({
      privateKey: await deviceKey(),
      transports: [webRTCDirect({ dataChannel }), circuitRelayTransport(), webRTC({ dataChannel, rtcConfiguration: { iceServers } }), webSockets()],
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      services: { identify: identify({ runOnConnectionOpen: false }) },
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
      if (reply.zipped !== undefined) return (await unzipJson(await reader.body())) as T;
      return reply.ok as T;
    } finally {
      void stream.close().catch(() => undefined);
    }
  }

  hello(): Promise<Hello> {
    return this.exchange<Hello>({ t: "hello", version: __APP_VERSION__ }) as Promise<Hello>;
  }

  pair(token: string, name: string): Promise<Hello> {
    return this.exchange<Hello>({ t: "pair", token, name }) as Promise<Hello>;
  }

  unlock(password: string): Promise<Hello> {
    return this.exchange<Hello>({ t: "unlock", password }) as Promise<Hello>;
  }

  leave(): Promise<unknown> {
    return this.exchange({ t: "leave" });
  }

  accounts(): Promise<Account[]> {
    return this.exchange<Account[]>({ t: "accounts" }) as Promise<Account[]>;
  }

  join(profile: string, password: string): Promise<Joined> {
    return this.exchange<Joined>({ t: "join", profile, password }) as Promise<Joined>;
  }

  push(subscription: { endpoint: string; p256dh: string; auth: string }): Promise<unknown> {
    return this.exchange({ t: "push", ...subscription });
  }

  async call(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
    const result = await this.exchange({ t: "call", cmd, args: args ?? {}, z: ZIPPED });
    return result instanceof Uint8Array ? result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) : result;
  }

  async upload(cmd: string, bytes: Uint8Array, headers?: Record<string, string>): Promise<unknown> {
    const result = await this.exchange({ t: "upload", cmd, headers: headers ?? {}, z: ZIPPED }, bytes);
    return result instanceof Uint8Array ? result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) : result;
  }

  async stage(file: Blob, name: string, onProgress?: (sent: number) => void): Promise<string> {
    const result = (await this.exchange<{ path: string }>({ t: "stage", name }, file, onProgress)) as { path: string };
    return result.path;
  }

  async file(path: string, start: number, end: number | null, onHead: (head: { size: number; start: number; end: number; type: string }) => void, onChunk: (chunk: Uint8Array) => void, signal?: AbortSignal): Promise<void> {
    const stream = await this.open();
    const cancel = () => stream.abort(new Error("cancelled"));
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      await sendJson(stream, { t: "file", path, start, end });
      const reader = new Reader(stream);
      const reply = await reader.json<Reply<{ size: number; start: number; end: number; type: string }>>();
      if (reply.err) throw new RemoteError(reply.err.code ?? "unknown", reply.err.message ?? "");
      if (reply.ok) onHead(reply.ok);
      await reader.body(onChunk);
    } finally {
      signal?.removeEventListener("abort", cancel);
      if (!signal?.aborted) void stream.close().catch(() => undefined);
    }
  }

  private openEvents(): Promise<void> {
    if (this.events) return Promise.resolve();
    this.eventsOpening ??= this.startEvents().finally(() => {
      this.eventsOpening = null;
    });
    return this.eventsOpening;
  }

  private async startEvents(): Promise<void> {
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
    else if (!this.events && !this.eventsOpening) void this.openEvents().catch(() => undefined);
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
