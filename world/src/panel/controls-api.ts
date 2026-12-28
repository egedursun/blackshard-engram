import type { Text } from "../protocol";
import { LibraryError, problemOf, sayProblem } from "./library-api";

export type JobStatus = "running" | "exited" | "stopped";

export type Job = { id: string; command: string; cwd: string; status: JobStatus; exit_code: number | null; started_at: number; finished_at: number | null; bytes: number };

export type BackgroundWait = { cursor: string; changed: boolean; tasks: boolean };

export type JobOutput = { job: Job; output: string; offset: number; more: boolean };

export type RewindMode = "both" | "chat" | "files";

export type RewindPreview = { files: string[]; messages: number };

export type Rewound = { text: string; restored: string[] };

export type SpecterKind = "legacy" | "bond" | "expert" | "probe" | "custom";

export type Specter = { id: string; kind: SpecterKind; name: string | null; description: string | null; on: boolean; ready: boolean; workspace: boolean };

export type SpecterBook = { engraved: boolean; workspace_supported: boolean; specters: Specter[] };

export type ArtifactSaved = { version: number; content: string };

export type ArtifactVersioned = { version: number; latest: number; content: string; versions: { version: number; op: string; created_at: number }[] };

export type RuleKind = "shell" | "read" | "write" | "app";

export type PermissionRule = { id: string; kind: RuleKind; pattern: string; created_at: number };

export type Permissions = { rules: PermissionRule[]; blocked_apps: string[] };

export type TaskStatus = "open" | "in_progress" | "done" | "cancelled";

export type ApprovalChoice = "deny" | "once" | "session" | "always";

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

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = { method, credentials: "same-origin", signal };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const r = await fetch(path, init);
  if (!r.ok) throw await failed(r);
  return (await r.json()) as T;
}

const part = encodeURIComponent;

export const controls = {
  wait: (after: string | null, signal?: AbortSignal) => call<BackgroundWait>("GET", after === null ? "/api/background/wait" : `/api/background/wait?after=${part(after)}`, undefined, signal),
  output: (id: string, since: number) => call<JobOutput>("GET", `/api/shells/${part(id)}/output?since=${since}`),
  stopJob: (id: string) => call<{ stopped: boolean }>("POST", `/api/shells/${part(id)}/stop`, {}),
  note: (run: string, index: number, text: string) => call<{ state: "running" | "resumed" }>("POST", `/api/helpers/${part(run)}/${index}/message`, { text }),
  stopHelper: (run: string, index: number) => call<{ stopped: number }>("POST", `/api/helpers/${part(run)}/${index}/stop`, {}),
  decideApproval: (id: string | null, choice: ApprovalChoice) => call<{ decided: boolean }>("POST", "/api/approvals/decide", { id, choice }),
  taskStatus: (id: string, status: TaskStatus) => call<{ task: unknown }>("POST", `/api/tasks/${part(id)}/status`, { status }),
  rewindPreview: (message: number) => call<RewindPreview>("GET", `/api/rewind?message=${message}`),
  rewind: (message: number, mode: RewindMode) => call<Rewound>("POST", "/api/rewind", { message, mode }),
  specters: () => call<SpecterBook>("GET", "/api/specters"),
  saveArtifact: (id: string, content: string) => call<ArtifactSaved>("POST", `/api/artifacts/${part(id)}`, { content }),
  setCell: (id: string, row: number, col: number, value: string) => call<ArtifactSaved>("POST", `/api/artifacts/${part(id)}/cell`, { row, col, value }),
  deleteArtifact: (id: string) => call<{ deleted: boolean }>("DELETE", `/api/artifacts/${part(id)}`),
  artifactVersions: (id: string, version?: number) => call<ArtifactVersioned>("GET", `/api/artifacts/${part(id)}/versions${version ? `?version=${version}` : ""}`),
  restoreArtifact: (id: string, version: number) => call<ArtifactVersioned>("POST", `/api/artifacts/${part(id)}/restore`, { version }),
  forget: (id: string) => call<{ forgotten: boolean }>("POST", `/api/made/${part(id)}/forget`, {}),
  permissions: () => call<Permissions>("GET", "/api/permissions"),
};

type Listener = () => void;

const listeners = { background: new Set<Listener>() };

export function onChange(kind: keyof typeof listeners, listener: Listener): () => void {
  listeners[kind].add(listener);
  return () => listeners[kind].delete(listener);
}

export function changed(kind: keyof typeof listeners): void {
  for (const l of [...listeners[kind]]) l();
}

export function explained<T>(work: Promise<T>, lang: "tr" | "en"): Promise<T> {
  return work.catch((err: unknown) => {
    throw new Error(sayProblem(problemOf(err), lang));
  });
}

export function editing(lang: "tr" | "en") {
  return {
    save: (id: string, content: string) => explained(controls.saveArtifact(id, content), lang),
    setCell: (id: string, row: number, col: number, value: string) => explained(controls.setCell(id, row, col, value), lang),
    remove: (id: string) => explained(controls.deleteArtifact(id), lang).then(() => undefined),
    versions: (id: string, version?: number) => explained(controls.artifactVersions(id, version), lang),
    restore: (id: string, version: number) => explained(controls.restoreArtifact(id, version), lang),
  };
}
