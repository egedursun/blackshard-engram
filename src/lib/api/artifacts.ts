import { call, subscribe } from "./core";
import { downloadPath, onPhone } from "./phone-files";

export type ArtifactKind = "document" | "code" | "html" | "svg" | "slides" | "sheet";

export interface Artifact {
  id: string;
  sessionId: string | null;
  speaker: string | null;
  source: string;
  kind: ArtifactKind;
  language: string | null;
  title: string;
  version: number;
  chars: number;
  lines: number;
  createdAt: number;
  updatedAt: number;
}

export interface ArtifactVersion {
  version: number;
  op: "create" | "rewrite" | "replace" | "insert" | "edit" | "restore";
  byAssistant: boolean;
  createdAt: number;
}

export interface ArtifactView {
  artifact: Artifact;
  version: number;
  content: string;
  versions: ArtifactVersion[];
}

export interface ArtifactChange {
  id: string;
  version: number;
  sessionId: string | null;
}

export type SheetValue = { type: "empty" } | { type: "number"; value: number } | { type: "text"; value: string } | { type: "bool"; value: boolean } | { type: "error"; value: string };

export type DeckBlock = { type: "bullet"; level: number; text: string } | { type: "para"; text: string } | { type: "code"; text: string };

export interface DeckSlide {
  title: string | null;
  body: DeckBlock[];
  notes: string;
}

export interface ArtifactFocus {
  id: string;
  version: number | null;
  selection: string;
}

export const artifactApi = {
  artifacts: (query?: string) => call<Artifact[]>("artifacts_list", { query: query ?? null }),
  artifactGet: (id: string, version?: number) => call<ArtifactView>("artifact_get", { id, version: version ?? null }),
  artifactSave: (id: string, content: string) => call<ArtifactView>("artifact_save", { id, content }),
  artifactRestore: (id: string, version: number) => call<ArtifactView>("artifact_restore", { id, version }),
  artifactDelete: (id: string) => call<void>("artifact_delete", { id }),
  artifactExport: async (id: string, version?: number, format?: string) => {
    const path = await call<string | null>("artifact_export", { id, version: version ?? null, format: format ?? null });
    return onPhone() ? downloadPath(path) : path;
  },
  artifactFormats: (id: string) => call<string[]>("artifact_formats", { id }),
  sheetEvaluate: (text: string) => call<SheetValue[][]>("sheet_evaluate", { text }),
  sheetSetCell: (text: string, row: number, col: number, value: string) => call<string>("sheet_set_cell", { text, row, col, value }),
  deckParse: (text: string) => call<DeckSlide[]>("deck_parse", { text }),
  onArtifactChanged: (handler: (change: ArtifactChange) => void) => subscribe<ArtifactChange>("artifact://changed", handler),
};
