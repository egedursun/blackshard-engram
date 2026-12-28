type Opener = (url: string) => Promise<boolean>;

let opener: Opener | null = null;

export function setOpener(next: Opener | null): void {
  opener = next;
}

async function openExternal(url: string): Promise<void> {
  if (opener) {
    if (!(await opener(url))) throw new Error("not opened");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export type ArtifactKind = "document" | "code" | "html" | "svg" | "slides" | "sheet";

export type SheetValue = { type: "empty" } | { type: "number"; value: number } | { type: "text"; value: string } | { type: "bool"; value: boolean } | { type: "error"; value: string };

export type DeckBlock = { type: "bullet"; level: number; text: string } | { type: "para"; text: string } | { type: "code"; text: string };

export interface DeckSlide {
  title: string | null;
  body: DeckBlock[];
  notes: string;
}

export interface ArchiveItem {
  id: string;
  kind: string;
  title: string;
  written: boolean;
  missing: boolean;
  thumb: string | null;
  path: string | null;
  sessionId: string | null;
  speaker: string | null;
  speakerName: string | null;
  source: string;
  language: string | null;
  lines: number | null;
  version: number | null;
  updatedAt: number;
  bytes: number;
  width: number | null;
  height: number | null;
  prompt: string | null;
  durationMs: number | null;
  song: { style: string | null; bpm: number | null; keyscale: string | null } | null;
  folder: boolean;
  mime: string | null;
  own: boolean;
}

export type ArchiveQuery = { side: "made"; category: "all"; query: string; sort: "updated"; speaker: null; unnamed: boolean; source: null; offset: number; limit: number };

export type ArchivePage = { items: ArchiveItem[]; total: number; offset: number };

export function fileUrl(path: string): string {
  return path;
}

export function toBackendError(err: unknown): { message: string } {
  return { message: err instanceof Error ? err.message : String(err) };
}

const quiet = async (): Promise<() => void> => () => undefined;

export const api = {
  openExternal,
  archiveList: async (q: ArchiveQuery): Promise<ArchivePage> => (await import("./archive")).archiveList(q),
  onArtifactChanged: quiet,
  onDrawingChanged: quiet,
  onSongChanged: quiet,
  onMadeFileChanged: quiet,
  deckParse: async (text: string): Promise<DeckSlide[]> => (await import("./office")).parseDeck(text),
  sheetEvaluate: async (text: string): Promise<SheetValue[][]> => (await import("./office")).sheetValues(text),
};

export interface ChatToolBlock {
  type: "tool";
  id: string;
  name: string;
  input: unknown;
  status: "running" | "done" | "error";
  result?: string;
}

export interface ChatNoteBlock {
  type: "note";
  text: string;
}

export interface Photo {
  id: string;
  caption: string | null;
  path: string;
  mime: string;
}
