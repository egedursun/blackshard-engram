import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ActivityRecord, MessageView } from "../../src/protocol";
import { fakeMedia, type MediaLog } from "./fake-media";
import { downloadOf, msg, quietBackground, rig, settle, snapshot, type Rig } from "./rig";

const BLACKSHARD = join(__dirname, "../../..");
const source = (path: string) => readFileSync(join(BLACKSHARD, path), "utf8");

export function attachmentKinds(): string[] {
  const body = /interface ChatAttachmentRef \{[^}]*?kind: ([^;]+);/.exec(source("src/lib/api/chat.ts"));
  return [...(body?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => `attachment:${m[1]}`);
}

export function madeKinds(): string[] {
  const row = source("src/pages/chat/message-row.tsx");
  const from = new Map<string, string>();
  for (const [, names, mod] of row.matchAll(/import \{([^}]+)\} from "@\/components\/chat\/([^"]+)"/g)) for (const n of names.split(",")) from.set(n.trim().split(" as ").pop()!, mod);
  const out: string[] = [];
  for (const [, tool, card] of row.matchAll(/b\.name === "(\w+)"[^?]*\?\s*\(\s*<(\w+)/g)) {
    const mod = from.get(card);
    if (mod && /export function \w+IdOf\(/.test(source(`src/components/chat/${mod}.tsx`))) out.push(`made:${tool}`);
  }
  return out;
}

type Served = { mime: string; bytes: number };
type Check = "play" | "video" | "image" | "download";
type Case = { kind: string; how: string; messages: MessageView[]; steps?: ActivityRecord[]; card: string; check: Check; url: string; served: Record<string, Served> };

const person = (attachment_id: number, name: string, mime: string): MessageView => msg({ message_id: 10 + attachment_id, role: "person", text: "bak", attachments: [{ attachment_id, name, mime, size: 4096, chars: null }] });
const sent = (kind: string, id: number, name: string, mime: string, card: string, check: Check): Case => ({ kind: `attachment:${kind}`, how: `the person sent a ${kind}`, messages: [person(id, name, mime)], card, check, url: `/api/attachments/${id}`, served: { [`/api/attachments/${id}`]: { mime, bytes: 4096 } } });

const SONG_FILE = "66394c1abed84cd196f29d3f902bc3b3";
const step = (over: Partial<ActivityRecord>): ActivityRecord => ({ id: 1, kind: "tool", name: "compose", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over }) as ActivityRecord;

const CASES: Case[] = [
  sent("audio", 1, "sesli-not.m4a", "audio/mp4", '[data-sent] [data-audio-player]', "play"),
  sent("video", 2, "dogum-gunu.mp4", "video/mp4", '[data-sent] [data-video-card]', "video"),
  sent("image", 3, "deniz.jpg", "image/jpeg", '[data-sent] [data-chat-media]', "image"),
  sent("document", 4, "teklif.pdf", "application/pdf", '[data-sent] [data-file-card]', "download"),
  sent("package", 5, "proje.zip", "application/zip", '[data-sent] [data-file-card]', "download"),
  sent("file", 6, "veri.bin", "application/octet-stream", '[data-sent] [data-file-card]', "download"),
  {
    kind: "made:compose",
    how: "the engram composed a song and linked it in its answer, as BlackShard sends it",
    messages: [msg({ message_id: 30, text: `Yaptım.\n\n**Stars Over the Sea**: [MP3](/api/files/${SONG_FILE})`, job_id: "j9", files: [{ file_id: SONG_FILE, url: `/api/files/${SONG_FILE}`, kind: "audio", name: "MP3.mp3", mime: "audio/mpeg", size: 2_876_688 }] })],
    card: "[data-song]",
    check: "play",
    url: `/api/files/${SONG_FILE}`,
    served: { [`/api/files/${SONG_FILE}`]: { mime: "audio/mpeg", bytes: 2_876_688 } },
  },
  {
    kind: "made:compose",
    how: "the engram composed a song and the answer carries only the tool record",
    messages: [msg({ message_id: 31, text: "Besteledim.", job_id: "j9" })],
    steps: [step({ id: 4, name: "compose", input: JSON.stringify({ title: "Akşam" }), result: JSON.stringify({ song_id: "s1", title: "Akşam", length: "2:38" }) })],
    card: "[data-song]",
    check: "play",
    url: "/api/made/file/s1?ext=mp3",
    served: { "/api/made/file/s1?ext=mp3": { mime: "audio/mpeg", bytes: 3_000_000 } },
  },
  {
    kind: "made:draw",
    how: "the engram drew a picture and linked it in its answer",
    messages: [msg({ message_id: 32, text: "Çizdim.\n\n![Fener](/api/files/d1)", job_id: "j9", files: [{ file_id: "d1", url: "/api/files/d1", kind: "image", name: "Fener.png", mime: "image/png", size: 90_000 }] })],
    card: "[data-drawing-card], [data-drawing]",
    check: "image",
    url: "/api/files/d1",
    served: { "/api/files/d1": { mime: "image/png", bytes: 90_000 } },
  },
  {
    kind: "made:draw",
    how: "the engram drew a picture and the answer carries only the tool record",
    messages: [msg({ message_id: 33, text: "Çizdim.", job_id: "j9" })],
    steps: [step({ id: 5, name: "draw", input: JSON.stringify({ title: "Fener" }), result: JSON.stringify({ drawing_id: "d2", title: "Fener", width: 1024, height: 768 }) })],
    card: "[data-drawing-card], [data-drawing]",
    check: "image",
    url: "/api/made/file/d2?ext=png",
    served: { "/api/made/file/d2?ext=png": { mime: "image/png", bytes: 90_000 } },
  },
];

let media: { log: MediaLog; restore: () => void };
let fetched: string[] = [];

function serve(table: Record<string, Served>) {
  const before = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(String(input), "http://world.test");
      const key = `${url.pathname}${url.search}`;
      if (url.pathname.startsWith("/api/files/") || url.pathname.startsWith("/api/attachments/") || url.pathname.startsWith("/api/made/file/")) {
        fetched.push(key);
        const hit = table[key];
        if (!hit) return new Response(JSON.stringify({ error: { code: "unknown_file" } }), { status: 404, headers: { "content-type": "application/json" } });
        return new Response(new Uint8Array(16), { status: 200, headers: { "content-type": hit.mime, "content-length": String(hit.bytes), "accept-ranges": "bytes" } });
      }
      return before(input, init);
    }),
  );
}

async function show(c: Case): Promise<Rig> {
  quietBackground();
  serve(c.served);
  const r = await rig({ messages: c.messages });
  if (c.steps) r.api.activity.mockResolvedValue({ total: c.steps.length, offset: 0, next_offset: null, hidden_idle: 0, records: c.steps });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return r;
}

async function resolves(url: string | null): Promise<boolean> {
  if (!url) return false;
  const res = await fetch(url);
  return res.ok;
}

beforeEach(() => {
  fetched = [];
  media = fakeMedia();
});

afterEach(() => {
  media.restore();
  vi.unstubAllGlobals();
});

describe("every media kind BlackShard's chat shows also shows and plays in World's chat", () => {
  it("covers exactly the kinds BlackShard's chat renders, so a new kind cannot land in one app only", () => {
    const blackshard = [...attachmentKinds(), ...madeKinds()].sort();
    expect(blackshard.length).toBeGreaterThan(6);
    expect([...new Set(CASES.map((c) => c.kind))].sort()).toEqual(blackshard);
  });

  for (const c of CASES) {
    it(`${c.kind}: ${c.how}`, async () => {
      const r = await show(c);
      const card = await waitFor(() => {
        const found = r.$(c.card);
        expect(found, `${c.kind} renders its card`).toBeTruthy();
        return found as HTMLElement;
      });
      if (c.check === "play") {
        const button = within(card).getAllByRole("button").find((b) => !/[iİ]ndir|Download/.test(b.getAttribute("aria-label") ?? ""))!;
        await act(async () => fireEvent.click(button));
        await waitFor(() => expect(media.log.played).toContain(c.url));
        expect(media.log.refused).toEqual([]);
        expect(media.log.aborted).toBe(0);
        expect(card.querySelector("audio")!.paused).toBe(false);
        expect(button.hasAttribute("disabled")).toBe(false);
      } else if (c.check === "video") {
        await act(async () => fireEvent.click(within(card).getByRole("button", { name: /videosunu oynat|^Play dogum/ })));
        await waitFor(() => expect(media.log.played).toContain(c.url));
        expect(media.log.refused).toEqual([]);
      } else if (c.check === "image") {
        const img = await waitFor(() => {
          const found = card.querySelector("img");
          expect(found?.getAttribute("src")).toBeTruthy();
          return found!;
        });
        expect(img.getAttribute("src")).toBe(c.url);
        expect(await resolves(img.getAttribute("src"))).toBe(true);
      } else {
        const href = downloadOf(card);
        expect(href).toBe(c.url);
        expect(await resolves(href ?? null)).toBe(true);
      }
      expect(fetched.every((u) => c.served[u])).toBe(true);
    });
  }
});
