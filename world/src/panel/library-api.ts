import type { Text } from "../protocol";
import type { ArtifactKind } from "../ui/chat/artifact";

export type MadeKind = "artifacts" | "drawings" | "songs" | "written";

export type MadeArtifact = { id: string; title: string; kind: ArtifactKind; language: string | null; version: number; lines: number | null; chars: number | null; updated_at: number; own?: boolean };

export type MadeDrawing = { id: string; title: string; prompt: string; width: number | null; height: number | null; created_at: number };

export type MadeSong = { id: string; title: string; style: string; bpm: number | null; key: string | null; duration_ms: number | null; created_at: number };

export type MadeWritten = { id: string; title: string; path: string; folder: boolean; missing: boolean; bytes: number; mime: string | null; created_at: number; updated_at: number };

export type MadeItem<K extends MadeKind> = K extends "artifacts" ? MadeArtifact : K extends "drawings" ? MadeDrawing : K extends "written" ? MadeWritten : MadeSong;

export type MadePage<K extends MadeKind> = { kind: K; items: MadeItem<K>[]; total: number; next_offset: number | null };

export type MadeWhere = { conversation_id: number | null };

export class LibraryError extends Error {
  status: number;
  text: Text | null;
  constructor(status: number, text: Text | null) {
    super(text?.en ?? `HTTP ${status}`);
    this.status = status;
    this.text = text;
  }
}

async function failed(r: Response): Promise<LibraryError> {
  let text: Text | null = null;
  try {
    const body = (await r.json()) as { error?: Partial<Text> | null };
    const e = body.error;
    if (e && typeof e.tr === "string" && typeof e.en === "string" && typeof e.code === "string") text = { code: e.code as Text["code"], tr: e.tr, en: e.en };
  } catch {
    text = null;
  }
  return new LibraryError(r.status, text);
}

export type Problem = { status: number | null; text: Text | null };

export function problemOf(err: unknown): Problem {
  if (err instanceof LibraryError) return { status: err.status, text: err.text };
  return { status: null, text: null };
}

const PROBLEM = {
  tr: {
    offline: "Evren sunucusuna ulaşılamadı. Bağlantını denetleyip yeniden dene.",
    signedOut: "Oturumun kapanmış. Yeniden giriş yap.",
    refused: "Bu istek reddedildi.",
    missing: "Aranan yapıt bulunamadı.",
    tooMany: "Çok sık istendi. Biraz bekleyip yeniden dene.",
    blackshard: "BlackShard şu an cevap vermiyor.",
    server: "Sunucuda bir hata oldu.",
    other: "İstek tamamlanamadı.",
  },
  en: {
    offline: "Couldn't reach the world server. Check your connection and try again.",
    signedOut: "You're signed out. Sign in again.",
    refused: "This request was refused.",
    missing: "That piece couldn't be found.",
    tooMany: "Too many requests. Wait a moment and try again.",
    blackshard: "BlackShard isn't answering right now.",
    server: "Something went wrong on the server.",
    other: "The request didn't go through.",
  },
};

export function sayProblem(problem: Problem, lang: "tr" | "en"): string {
  if (problem.text) return lang === "tr" ? problem.text.tr : problem.text.en;
  const w = PROBLEM[lang] ?? PROBLEM.en;
  const s = problem.status;
  if (s === null) return w.offline;
  if (s === 401) return w.signedOut;
  if (s === 403) return w.refused;
  if (s === 404) return w.missing;
  if (s === 429) return w.tooMany;
  if (s === 502 || s === 503 || s === 504) return w.blackshard;
  if (s >= 500) return w.server;
  return w.other;
}

export function madeUrl(kind: MadeKind, offset: number, limit: number, query: string): string {
  const q = new URLSearchParams({ kind, offset: String(offset), limit: String(limit) });
  if (query.trim()) q.set("query", query.trim());
  return `/api/made?${q.toString()}`;
}

export function madeFileUrl(id: string, ext: "png" | "mp3"): string {
  return `/api/made/file/${encodeURIComponent(id)}?ext=${ext}`;
}

export function madeWhereUrl(id: string): string {
  return `/api/made/where?id=${encodeURIComponent(id)}`;
}

export async function listMade<K extends MadeKind>(kind: K, offset: number, limit: number, query = ""): Promise<MadePage<K>> {
  const r = await fetch(madeUrl(kind, offset, limit, query), { credentials: "same-origin" });
  if (!r.ok) throw await failed(r);
  return (await r.json()) as MadePage<K>;
}

export async function madeWhere(id: string): Promise<MadeWhere> {
  const r = await fetch(madeWhereUrl(id), { credentials: "same-origin" });
  if (!r.ok) throw await failed(r);
  return (await r.json()) as MadeWhere;
}

export async function madeSource(url: string): Promise<string> {
  const r = await fetch(url, { credentials: "same-origin" });
  if (!r.ok) throw await failed(r);
  return await r.text();
}
