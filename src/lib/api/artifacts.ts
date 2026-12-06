import { call, subscribe } from "./core";

export type ArtifactKind = "document" | "code" | "html" | "svg";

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
  artifactExport: (id: string, version?: number) => call<string | null>("artifact_export", { id, version: version ?? null }),
  onArtifactChanged: (handler: (change: ArtifactChange) => void) => subscribe<ArtifactChange>("artifact://changed", handler),
};
