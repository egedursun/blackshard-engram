import { call, subscribe } from "./core";
import { downloadPath, onPhone } from "./phone-files";

export type ArchiveSide = "sent" | "made";
export type Category = "documents" | "code" | "images" | "audio" | "videos" | "packages" | "other";
export type ArchiveCategory = "all" | Category;
export type ArchiveSort = "newest" | "oldest" | "updated" | "name" | "largest";
export type ArchiveSentKind = "document" | "image" | "audio" | "video" | "package" | "file";
export type ArchiveMadeKind = "document" | "code" | "html" | "svg" | "slides" | "sheet" | "drawing" | "song" | "folder";

export interface ArchiveItem {
  speakerName: string | null;
  sentByYou: boolean;
  id: string;
  side: ArchiveSide;
  category: Exclude<ArchiveCategory, "all">;
  kind: ArchiveSentKind | ArchiveMadeKind;
  title: string;
  mime: string | null;
  bytes: number;
  chars: number;
  durationMs: number | null;
  heard: "pending" | "ready" | "failed" | null;
  speaker: string | null;
  source: "chat" | "api" | "mcp" | string;
  sessionId: string | null;
  sessionTitle: string | null;
  path: string | null;
  language: string | null;
  version: number | null;
  lines: number | null;
  files: number | null;
  excerpt: string | null;
  head: string | null;
  svg: string | null;
  thumb: string | null;
  textOnly: boolean;
  prompt: string | null;
  seed: number | null;
  reason: "request" | "proactive" | string | null;
  width: number | null;
  height: number | null;
  written: boolean;
  missing: boolean;
  song: SongDetails | null;
  createdAt: number;
  updatedAt: number;
}

export interface SongDetails {
  style: string;
  lyrics: string | null;
  voice: "own" | "other" | "none" | string;
  about: string | null;
  bpm: number | null;
  keyscale: string | null;
  timesignature: string | null;
}

export interface ArchiveEntry {
  path: string;
  bytes: number | null;
}

export interface ArchiveQuery {
  side: ArchiveSide;
  category: ArchiveCategory;
  query: string;
  sort: ArchiveSort;
  speaker: string | null;
  unnamed: boolean;
  source: string | null;
  offset: number;
  limit: number;
}

export interface ArchivePage {
  items: ArchiveItem[];
  total: number;
  offset: number;
  counts: { sent: Record<string, number>; made: Record<string, number>; shown: Record<string, number> };
  speakers: string[];
  names: Record<string, string>;
  sources: string[];
  listening: number;
}

export const archiveApi = {
  archiveList: (query: ArchiveQuery) => call<ArchivePage>("archive_list", { query }),
  archiveUnmoved: () => call<{ count: number; folders: string[] }>("archive_unmoved"),
  archiveItem: (id: string) => call<ArchiveItem | null>("archive_item", { id }),
  archiveText: (id: string) => call<string>("archive_text", { id }),
  archiveSaveCopy: async (id: string) => {
    const path = await call<string | null>("archive_save_copy", { id });
    return onPhone() ? downloadPath(path) : path;
  },
  archiveReveal: (id: string) => call<void>("archive_reveal", { id }),
  drawingDelete: (id: string) => call<void>("archive_drawing_delete", { id }),
  songDelete: (id: string) => call<void>("archive_song_delete", { id }),
  fileForget: (id: string) => call<void>("archive_file_forget", { id }),
  archiveEntries: (id: string) => call<ArchiveEntry[]>("archive_entries", { id }),
  archiveEntryText: (id: string, path: string) => call<string>("archive_entry_text", { id, path }),
  archiveEntryReveal: (id: string, path: string) => call<void>("archive_entry_reveal", { id, path }),
  onMadeFileChanged: (handler: () => void) => subscribe<null>("made-file://changed", () => handler()),
  onDrawingChanged: (handler: (change: DrawingChange) => void) => subscribe<DrawingChange>("drawing://changed", handler),
  onSongChanged: (handler: (change: DrawingChange) => void) => subscribe<DrawingChange>("song://changed", handler),
};

export interface DrawingChange {
  id: string;
  sessionId: string | null;
  messageId: string | null;
}
