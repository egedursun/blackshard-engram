import { listMade, madeFileUrl, problemOf, sayProblem, type MadeArtifact, type MadeDrawing, type MadeSong, type MadeWritten } from "../../../panel/library-api";
import type { ArchiveItem, ArchiveQuery, ArchivePage } from "./api";
import { locale } from "./i18n";

type Row = (MadeArtifact & { made: "artifacts" }) | (MadeDrawing & { made: "drawings"; updated_at: number }) | (MadeSong & { made: "songs"; updated_at: number }) | (MadeWritten & { made: "written" });

const seen = new Map<string, ArchiveItem>();

function fileKind(row: MadeWritten): string {
  if (row.folder) return "folder";
  const mime = row.mime ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (/zip|tar|gzip|7z|rar/.test(mime)) return "package";
  if (mime.startsWith("text/") || /pdf|json|xml|word|sheet|presentation|opendocument|rtf|csv|markdown/.test(mime)) return "document";
  return "file";
}

function itemOf(row: Row): ArchiveItem {
  const base = { id: row.id, title: row.title, sessionId: null, speaker: null, speakerName: null, source: "chat", missing: false, written: false, thumb: null, path: null, language: null, lines: null, version: null, bytes: 0, width: null, height: null, prompt: null, durationMs: null, song: null, folder: false, mime: null, own: false, updatedAt: row.updated_at };
  if (row.made === "artifacts") return { ...base, kind: row.kind, language: row.language, lines: row.lines, version: row.version, own: row.own === true };
  if (row.made === "drawings") return { ...base, kind: "drawing", path: madeFileUrl(row.id, "png"), width: row.width, height: row.height, prompt: row.prompt || null };
  if (row.made === "songs") return { ...base, kind: "song", path: madeFileUrl(row.id, "mp3"), durationMs: row.duration_ms, song: { style: row.style || null, bpm: row.bpm, keyscale: row.key } };
  return { ...base, kind: fileKind(row), written: true, missing: row.missing, path: row.path, bytes: row.bytes, folder: row.folder, mime: row.mime };
}

export async function archiveList(q: ArchiveQuery): Promise<ArchivePage> {
  const page = await listMade("all" as never, q.offset, q.limit, q.query).catch((err: unknown) => {
    throw new Error(problemText(err));
  });
  const items = (page.items as unknown as Row[]).map(itemOf);
  for (const item of items) seen.set(item.id, item);
  return { items, total: page.total, offset: q.offset };
}

export function archiveItem(id: string): ArchiveItem | null {
  return seen.get(id) ?? null;
}

export function forgotten(id: string): void {
  seen.delete(id);
}

export function problemText(err: unknown): string {
  return sayProblem(problemOf(err), locale().startsWith("tr") ? "tr" : "en");
}
