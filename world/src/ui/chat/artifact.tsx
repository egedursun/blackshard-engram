import { createContext, lazy, Suspense, useEffect, useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { BlockSkeleton, Delayed } from "../skeleton";
import { useArtifactPanel } from "./artifacts/panel-state";
import { KindIcon } from "./artifacts/artifact-meta";

export { KindIcon };

export type ArtifactKind = "document" | "code" | "html" | "svg" | "slides" | "sheet";

export type ArtifactOp = "create" | "rewrite" | "replace" | "insert";

export type Artifact = { id: string | null; title: string; kind: ArtifactKind; content: string | null; language: string | null; version: number | null; op: ArtifactOp | null; at: number | null; origin?: string | null };

export type ArtifactStep = { name: string; input: string; result: string | null; status: string; at: number | null; key?: string | number };

export type ArtifactSaved = { version: number; content: string };

export type ArtifactVersioned = { version: number; latest: number; content: string; versions: { version: number; op: string; created_at: number }[] };

export type ArtifactSource = {
  latest: (id: string, format: string) => Promise<string>;
  versions?: (id: string, version?: number) => Promise<ArtifactVersioned>;
  restore?: (id: string, version: number) => Promise<ArtifactVersioned>;
  exportUrl: (id: string, format: string) => string;
  save?: (id: string, content: string) => Promise<ArtifactSaved>;
  setCell?: (id: string, row: number, col: number, value: string) => Promise<ArtifactSaved>;
  remove?: (id: string) => Promise<void>;
};

const KINDS: ArtifactKind[] = ["document", "code", "html", "svg", "slides", "sheet"];
const EDITS = ["artifact_create", "artifact_str_replace", "artifact_insert"];

const LANGUAGE_EXT: Record<string, string> = {
  python: "py",
  py: "py",
  javascript: "js",
  js: "js",
  typescript: "ts",
  ts: "ts",
  tsx: "tsx",
  jsx: "jsx",
  rust: "rs",
  rs: "rs",
  go: "go",
  golang: "go",
  java: "java",
  kotlin: "kt",
  swift: "swift",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  csharp: "cs",
  "c#": "cs",
  ruby: "rb",
  php: "php",
  shell: "sh",
  bash: "sh",
  sh: "sh",
  sql: "sql",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  css: "css",
  scss: "scss",
  html: "html",
  xml: "xml",
  markdown: "md",
  md: "md",
  lua: "lua",
  r: "r",
  dart: "dart",
  scala: "scala",
};

export const ArtifactSourceContext = createContext<ArtifactSource | null>(null);

export const ArtifactSourceProvider = ArtifactSourceContext.Provider;

function parse(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function sourceFormat(kind: ArtifactKind, language: string | null): string {
  if (kind === "document" || kind === "slides") return "md";
  if (kind === "sheet") return "csv";
  if (kind === "html") return "html";
  if (kind === "svg") return "svg";
  return LANGUAGE_EXT[(language ?? "").toLowerCase()] ?? "txt";
}

export function exportFormats(kind: ArtifactKind, language: string | null): string[] {
  if (kind === "slides") return ["pptx", "md"];
  if (kind === "sheet") return ["xlsx", "csv"];
  return [sourceFormat(kind, language)];
}

export function artifactOf(input: string): Artifact | null {
  const v = parse(input);
  if (!v) return null;
  const kind = KINDS.includes(v.kind as ArtifactKind) ? (v.kind as ArtifactKind) : "document";
  const content = str(v.content);
  const title = str(v.title)?.trim() || null;
  if (content === null || title === null) return null;
  return { id: str(v.id), title, kind, content, language: str(v.language), version: null, op: "create", at: null };
}

export function replaceOnce(text: string, old: string, next: string): string {
  if (!old) return text;
  const at = text.indexOf(old);
  return at < 0 ? text : text.slice(0, at) + next + text.slice(at + old.length);
}

export function insertAfter(text: string, line: number, added: string): string {
  const lines = text === "" ? [] : text.split("\n");
  const at = Math.max(0, Math.min(lines.length, Math.floor(line)));
  return [...lines.slice(0, at), ...added.split("\n"), ...lines.slice(at)].join("\n");
}

function looseString(raw: string, key: string): string | null {
  const at = new RegExp(`"${key}"\\s*:\\s*"`).exec(raw);
  if (!at) return null;
  let i = at.index + at[0].length;
  let body = "";
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\\") {
      if (i + 1 >= raw.length) break;
      const next = raw[i + 1];
      if (next === "u") {
        if (i + 6 > raw.length) break;
        body += raw.slice(i, i + 6);
        i += 6;
      } else {
        body += raw.slice(i, i + 2);
        i += 2;
      }
      continue;
    }
    if (ch === '"') break;
    body += ch;
    i += 1;
  }
  try {
    return JSON.parse(`"${body}"`) as string;
  } catch {
    return body;
  }
}

export function cutInput(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  const out: Record<string, unknown> = {};
  for (const key of ["id", "title", "kind", "language", "content", "old_str", "new_str", "text"]) {
    const v = looseString(raw, key);
    if (v !== null) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

export function artifactsOf(steps: ArtifactStep[]): Artifact[] {
  const out = new Map<string, Artifact>();
  let loose = 0;
  for (const step of steps) {
    if (!EDITS.includes(step.name) || step.status === "error" || step.status === "denied" || step.status === "cancelled") continue;
    const input = parse(step.input) ?? (step.status === "running" ? cutInput(step.input) : null) ?? {};
    const made = (parse(step.result)?.artifact ?? null) as Record<string, unknown> | null;
    const id = str(made?.id) ?? str(input.id);
    const key = id ?? `loose-${loose++}`;
    const before = out.get(key);
    const kindOf = (v: unknown): ArtifactKind | null => (KINDS.includes(v as ArtifactKind) ? (v as ArtifactKind) : null);
    const kind = kindOf(made?.kind) ?? kindOf(input.kind) ?? before?.kind ?? "document";
    const title = (str(made?.title) ?? str(input.title) ?? before?.title ?? "").trim();
    const language = str(made?.language) ?? str(input.language) ?? before?.language ?? null;
    const version = typeof made?.version === "number" ? made.version : before?.version ?? null;
    let content = before?.content ?? null;
    let op: ArtifactOp = "create";
    if (step.name === "artifact_create") {
      op = before || str(input.id) ? "rewrite" : "create";
      content = str(input.content) ?? content;
    } else if (step.name === "artifact_str_replace") {
      op = "replace";
      content = content === null ? null : replaceOnce(content, str(input.old_str) ?? "", str(input.new_str) ?? "");
    } else {
      op = "insert";
      const line = typeof input.insert_line === "number" ? input.insert_line : Number(input.insert_line ?? 0) || 0;
      content = content === null ? null : insertAfter(content, line, str(input.text) ?? "");
    }
    const origin = before?.origin ?? (step.key !== undefined ? String(step.key) : null);
    out.set(key, { id, title: title || before?.title || "", kind, content, language, version, op, at: step.at, origin });
  }
  return [...out.values()].filter((a) => a.title || a.id);
}

export type ArtifactFocus = { title: string; selection: string };

export type ArtifactAsk = { name: string; disabledReason: string | null; ask: (text: string, focus: ArtifactFocus) => Promise<boolean> };

export const ArtifactAskContext = createContext<ArtifactAsk | null>(null);

export const ArtifactAskProvider = ArtifactAskContext.Provider;

export type ViewerProps = { artifact: Artifact; open: boolean; onClose: () => void; onBack?: () => void; onLibrary?: () => void; onGoToChat?: () => void; running?: boolean; docked?: boolean; editable?: boolean; onDeleted?: () => void; onTouched?: () => void };

const LazyViewer = lazy(() => import("./artifacts/artifact-viewer").then((m) => ({ default: m.ArtifactViewer })));

export function ArtifactViewer(props: ViewerProps) {
  return (
    <Suspense fallback={null}>
      <LazyViewer {...props} />
    </Suspense>
  );
}

function lineCount(text: string): number {
  return text ? text.split("\n").length : 0;
}

export function measure(a: { content: string | null }, t: ReturnType<typeof useUi>): string | null {
  if (a.content === null) return null;
  return t.artifacts.lines(lineCount(a.content));
}

export function kindOf(a: Pick<Artifact, "kind" | "language">, t: ReturnType<typeof useUi>): string {
  return [t.artifacts.kinds[a.kind], a.kind === "code" ? a.language : null].filter(Boolean).join(" · ");
}

export function metaOf(a: Artifact, t: ReturnType<typeof useUi>): string {
  return [kindOf(a, t), measure(a, t), a.version !== null && a.version > 1 ? t.artifacts.versionOnly(a.version) : null].filter(Boolean).join(" · ");
}

const AUTO_OPENED = new Set<string>();

export function forgetAutoOpened(): void {
  AUTO_OPENED.clear();
}

export function autoKeyOf(a: Artifact | null): string {
  if (!a) return "";
  if (a.origin) return `step:${a.origin}`;
  return a.id ? `id:${a.id}` : "";
}

function roomy(): boolean {
  return typeof window !== "undefined" && (window.matchMedia?.("(min-width: 1024px)").matches ?? true);
}

export function ArtifactCard({ artifact, running, loading, autoOpen = false }: { artifact: Artifact | null; running?: boolean; loading?: boolean; autoOpen?: boolean }) {
  const t = useUi();
  const L = t.artifacts;
  const [open, setOpen] = useState<false | "modal" | "docked">(false);
  const [auto, setAuto] = useState(false);
  const panel = useArtifactPanel();
  const panelOpen = panel?.view != null;
  const autoKey = autoKeyOf(artifact);
  useEffect(() => {
    if (panelOpen) setOpen(false);
  }, [panelOpen]);
  useEffect(() => {
    if (!autoOpen || !autoKey || AUTO_OPENED.has(autoKey)) return;
    AUTO_OPENED.add(autoKey);
    panel?.close();
    setOpen(roomy() ? "docked" : "modal");
    setAuto(true);
  }, [autoOpen, autoKey]);
  useEffect(() => {
    if (running || !auto) return;
    setAuto(false);
    setOpen(false);
  }, [running, auto]);
  if (!artifact) {
    return loading ? (
      <Delayed>
        <BlockSkeleton blocks={1} className="w-full max-w-md" />
      </Delayed>
    ) : null;
  }
  const streamed = artifact.content ? lineCount(artifact.content) : 0;
  const lines = artifact.content !== null ? lineCount(artifact.content) : null;
  const meta = running ? [L.writing, streamed ? L.lines(streamed) : null].filter(Boolean).join(" · ") : [L.kinds[artifact.kind] ?? artifact.kind, lines !== null ? L.lines(lines) : null, artifact.version && artifact.version > 1 ? L.versionOnly(artifact.version) : null].filter(Boolean).join(" · ");
  const active = open !== false;
  return (
    <>
      <button
        type="button"
        data-artifact={artifact.kind}
        data-artifact-version={artifact.version ?? undefined}
        data-artifact-active={active || undefined}
        disabled={!artifact.id}
        onClick={() => {
          if (!artifact.id) return;
          setAuto(false);
          panel?.close();
          setOpen(roomy() ? "docked" : "modal");
        }}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group flex w-full max-w-md cursor-pointer items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
          active ? "ring-brand-violet/50 bg-brand-violet/[0.06]" : "ring-border/70 hover:bg-accent/40 hover:ring-brand-violet/35",
        )}
      >
        <KindIcon kind={artifact.kind} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium text-foreground/90">{artifact.title || L.writing}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            {running && <Loader2 className="size-3 animate-spin text-brand-cyan" />}
            <span data-artifact-meta className="truncate">
              {meta}
            </span>
          </span>
        </span>
        {artifact.id && <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
      </button>
      {open && (
        <ArtifactViewer
          artifact={artifact}
          open
          docked={open === "docked"}
          running={running}
          editable={artifact.id !== null}
          onTouched={auto ? () => setAuto(false) : undefined}
          onLibrary={
            panel && artifact.id
              ? () => {
                  setAuto(false);
                  setOpen(false);
                  panel.library();
                }
              : undefined
          }
          onClose={() => {
            setAuto(false);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
