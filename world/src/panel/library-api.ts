import type { ArtifactKind } from "../ui/chat/artifact";

export type MadeKind = "artifacts" | "drawings" | "songs";

export type MadeArtifact = { id: string; title: string; kind: ArtifactKind; language: string | null; version: number; lines: number | null; chars: number | null; updated_at: number };

export type MadeDrawing = { id: string; title: string; prompt: string; width: number | null; height: number | null; created_at: number };

export type MadeSong = { id: string; title: string; style: string; bpm: number | null; key: string | null; duration_ms: number | null; created_at: number };

export type MadeItem<K extends MadeKind> = K extends "artifacts" ? MadeArtifact : K extends "drawings" ? MadeDrawing : MadeSong;

export type MadePage<K extends MadeKind> = { kind: K; items: MadeItem<K>[]; total: number; next_offset: number | null };

export type MadeWhere = { conversation_id: number | null };

export class LibraryError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function failed(r: Response): Promise<LibraryError> {
  let message = `HTTP ${r.status}`;
  try {
    const body = (await r.json()) as { error?: { en?: string } };
    if (body.error?.en) message = body.error.en;
  } catch {
    message = `HTTP ${r.status}`;
  }
  return new LibraryError(r.status, message);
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
