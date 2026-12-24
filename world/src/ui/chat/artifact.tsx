import { createContext, useContext, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Code2, Copy, Download, FileText, LayoutTemplate, Loader2, Pencil, Presentation, Shapes, Sheet, Trash2, TriangleAlert, X, type LucideIcon } from "lucide-react";

import { useLang, useUi } from "../i18n";
import { cn } from "../utils";
import { Button } from "../button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../dialog";
import { FloatingLayerContext } from "../floating-layer";
import { announceInset } from "../scene-inset";
import { Segmented } from "../segmented";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../alert-dialog";
import { CodeBlock } from "./code-block";
import { Markdown } from "./markdown";
import { useCopy } from "./use-copy";
import { SelectionAsk, useAsk } from "./selection-ask";

export type ArtifactKind = "document" | "code" | "html" | "svg" | "slides" | "sheet";

export type ArtifactOp = "create" | "rewrite" | "replace" | "insert";

export type Artifact = { id: string | null; title: string; kind: ArtifactKind; content: string | null; language: string | null; version: number | null; op: ArtifactOp | null; at: number | null; origin?: string | null };

export type ArtifactStep = { name: string; input: string; result: string | null; status: string; at: number | null; key?: string | number };

export type ArtifactSaved = { version: number; content: string };

export type ArtifactSource = {
  latest: (id: string, format: string) => Promise<string>;
  exportUrl: (id: string, format: string) => string;
  save?: (id: string, content: string) => Promise<ArtifactSaved>;
  setCell?: (id: string, row: number, col: number, value: string) => Promise<ArtifactSaved>;
  remove?: (id: string) => Promise<void>;
};

const ICONS: Record<ArtifactKind, LucideIcon> = { document: FileText, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet };
const KINDS = Object.keys(ICONS) as ArtifactKind[];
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

const ArtifactSourceContext = createContext<ArtifactSource | null>(null);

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

export function KindIcon({ kind, className }: { kind: ArtifactKind; className?: string }) {
  const Icon = ICONS[kind] ?? FileText;
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25", className)}>
      <Icon className="size-[55%]" aria-hidden="true" />
    </span>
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
  return [kindOf(a, t), measure(a, t), a.version !== null && a.version > 1 ? t.artifacts.version(a.version) : null].filter(Boolean).join(" · ");
}

export function viewerMeta(a: Artifact, content: string | null, fresh: boolean, t: ReturnType<typeof useUi>, lang: "tr" | "en"): string {
  const same = !fresh || content === a.content;
  return [kindOf(a, t), measure({ content }, t), same && a.op ? `${t.artifacts.ops[a.op]}${a.at ? ` · ${relativeTime(lang, a.at)}` : ""}` : null].filter(Boolean).join(" · ");
}

export function rowsOf(content: string): string[][] {
  const text = content.trim();
  if (text.startsWith("[")) {
    try {
      const rows = JSON.parse(text) as unknown[];
      if (Array.isArray(rows)) return rows.map((r) => (Array.isArray(r) ? r.map((c) => (c === null || c === undefined ? "" : String(c))) : [String(r)]));
    } catch {
      return [];
    }
  }
  const sep = text.includes("\t") ? "\t" : ",";
  return text.split("\n").map((line) => {
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"' && quoted) {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = !quoted;
      else if (ch === sep && !quoted) {
        cells.push(cur);
        cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    return cells;
  });
}

function saveBlob(a: Artifact, content: string) {
  const ext = sourceFormat(a.kind, a.language);
  const blob = new Blob([content], { type: a.kind === "html" ? "text/html" : a.kind === "svg" ? "image/svg+xml" : "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${a.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "artifact"}.${ext}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatInfo(t: ReturnType<typeof useUi>, format: string): { title: string; note: string } {
  return t.artifacts.formats[format] ?? { title: `${t.artifacts.formats.code.title} (.${format})`, note: t.artifacts.formats.code.note };
}

function Downloads({ a, content }: { a: Artifact; content: string | null }) {
  const t = useUi();
  const source = useContext(ArtifactSourceContext);
  const formats = exportFormats(a.kind, a.language);
  if (!a.id || !source) {
    return (
      <Button variant="outline" size="sm" disabled={content === null} onClick={() => content !== null && saveBlob(a, content)}>
        <Download /> {t.artifacts.download}
      </Button>
    );
  }
  if (formats.length === 1) {
    return (
      <Button asChild variant="outline" size="sm">
        <a data-artifact-download={formats[0]} href={source.exportUrl(a.id, formats[0])} download aria-label={`${t.artifacts.download} · ${formatInfo(t, formats[0]).title}`}>
          <Download /> {t.artifacts.download}
        </a>
      </Button>
    );
  }
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <Button variant="outline" size="sm" data-artifact-downloads aria-label={t.artifacts.downloadAs}>
          <Download /> {t.artifacts.download} <ChevronDown className="opacity-70" />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} collisionPadding={12} className="z-[170] w-[18rem] rounded-xl bg-popover p-1 shadow-lg ring-1 ring-border/70 outline-none">
          <Menu.Label className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">{t.artifacts.downloadAs}</Menu.Label>
          {formats.map((f) => {
            const info = formatInfo(t, f);
            return (
              <Menu.Item key={f} asChild>
                <a data-artifact-download={f} href={source.exportUrl(a.id!, f)} download className="flex cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-2 outline-none select-none data-[highlighted]:bg-accent max-md:min-h-11">
                  <span className="text-[13px] font-medium text-foreground">{info.title}</span>
                  <span className="text-[11.5px] leading-4 text-muted-foreground">{info.note}</span>
                </a>
              </Menu.Item>
            );
          })}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function CopyContent({ content }: { content: string | null }) {
  const t = useUi();
  const [copied, copy, failed] = useCopy();
  return (
    <Button variant="ghost" size="sm" data-artifact-copy disabled={content === null} onClick={() => content !== null && copy(content)} aria-live="polite">
      {copied ? <Check className="text-success" /> : <Copy />} {failed ? t.common.copyFailed : copied ? t.artifacts.copied : t.artifacts.copy}
    </Button>
  );
}

function useLatest(a: Artifact, open: boolean): { content: string | null; state: "local" | "loading" | "fresh" | "stale" | "missing" } {
  const source = useContext(ArtifactSourceContext);
  const [fetched, setFetched] = useState<{ key: string; content: string | null; failed: boolean } | null>(null);
  const key = `${a.id}|${a.version}|${a.content?.length ?? -1}`;
  useEffect(() => {
    if (!open || !a.id || !source) return;
    let on = true;
    source.latest(a.id, sourceFormat(a.kind, a.language)).then(
      (content) => on && setFetched({ key, content, failed: false }),
      () => on && setFetched({ key, content: null, failed: true }),
    );
    return () => {
      on = false;
    };
  }, [open, a.id, a.kind, a.language, source, key]);
  if (!a.id || !source) return { content: a.content, state: "local" };
  if (!fetched || fetched.key !== key) return { content: a.content, state: "loading" };
  if (fetched.failed) return { content: a.content, state: a.content === null ? "missing" : "stale" };
  return { content: fetched.content, state: "fresh" };
}

function relativeTime(lang: "tr" | "en", at: number): string {
  const rtf = new Intl.RelativeTimeFormat(lang === "tr" ? "tr-TR" : "en-GB", { numeric: "auto", style: "short" });
  const s = Math.round((at - Date.now()) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
  return new Date(at).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short" });
}

function Slides({ content }: { content: string }) {
  const t = useUi();
  const slides = useMemo(() => content.split(/\n\s*---+\s*\n/).filter((s) => s.trim()), [content]);
  const [at, setAt] = useState(0);
  const i = Math.min(at, slides.length - 1);
  return (
    <div className="space-y-3">
      <div className="grid aspect-video place-items-center overflow-auto rounded-xl bg-gradient-to-br from-card to-background p-8 ring-1 ring-inset ring-border/70">
        <Markdown text={slides[i] ?? ""} className="w-full max-w-[640px] text-[15px]" />
      </div>
      <div className="flex items-center justify-center gap-3">
        <Button variant="outline" size="icon-sm" onClick={() => setAt(Math.max(0, i - 1))} disabled={i === 0} aria-label={t.artifacts.previous}>
          <ChevronLeft />
        </Button>
        <span className="min-w-24 text-center text-[12px] text-muted-foreground tabular-nums">{t.artifacts.slide(i + 1, slides.length)}</span>
        <Button variant="outline" size="icon-sm" onClick={() => setAt(Math.min(slides.length - 1, i + 1))} disabled={i >= slides.length - 1} aria-label={t.artifacts.next}>
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

export function columnName(index: number): string {
  let name = "";
  let n = index;
  for (;;) {
    name = String.fromCharCode(65 + (n % 26)) + name;
    if (n < 26) return name;
    n = Math.floor(n / 26) - 1;
  }
}

function SheetView({ content, onEditCell }: { content: string; onEditCell?: (row: number, col: number, value: string) => Promise<void> }) {
  const t = useUi();
  const S = t.artifacts.sheet;
  const rows = useMemo(() => rowsOf(content), [content]);
  const [head, ...body] = rows;
  const [selected, setSelected] = useState<[number, number]>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!onEditCell) {
    return (
      <div className="overflow-auto rounded-xl ring-1 ring-inset ring-border/70 scrollbar-thin">
        <table className="w-full border-collapse text-[12.5px] tabular-nums">
          {head && (
            <thead className="sticky top-0 bg-card">
              <tr>
                {head.map((c, i) => (
                  <th key={i} className="border-b border-border px-3 py-2 text-left font-medium text-foreground">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {body.map((r, i) => (
              <tr key={i} className="odd:bg-background/30">
                {r.map((c, j) => (
                  <td key={j} className="border-b border-border/50 px-3 py-1.5 text-foreground/85">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const total = rows.length + 1;
  const cols = Math.max(1, ...rows.map((r) => r.length)) + 1;
  const [r, c] = selected;
  const current = rows[r]?.[c] ?? "";
  const ref = `${columnName(c)}${r + 1}`;
  const commit = async (value: string) => {
    if (value === current) {
      setEditing(null);
      return;
    }
    setSaving(true);
    try {
      await onEditCell(r, c, value);
      setEditing(null);
    } catch {
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };
  const move = (dr: number, dc: number) => setSelected(([y, x]) => [Math.max(0, Math.min(total - 1, y + dr)), Math.max(0, Math.min(cols - 1, x + dc))]);
  const onKey = (e: KeyboardEvent) => {
    if (editing !== null) return;
    const keys: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1] };
    if (keys[e.key]) {
      e.preventDefault();
      move(...keys[e.key]);
    } else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      setEditing(current);
    } else if ((e.key === "Delete" || e.key === "Backspace") && current) {
      e.preventDefault();
      void commit("");
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setEditing(e.key);
    }
  };
  return (
    <div data-sheet-editor className="overflow-hidden rounded-xl ring-1 ring-inset ring-border/70">
      <div className="flex items-center gap-2 border-b border-border/60 bg-card px-3 py-1.5">
        <span data-sheet-ref className="w-12 shrink-0 rounded-md bg-background/60 px-1.5 py-0.5 text-center font-mono text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
          {ref}
        </span>
        <span className="font-mono text-[12px] text-muted-foreground italic">fx</span>
        {editing !== null ? (
          <input
            autoFocus
            data-sheet-input
            value={editing}
            disabled={saving}
            onChange={(e) => setEditing(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commit(editing).then(() => move(1, 0));
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setEditing(null);
              }
            }}
            onBlur={() => void commit(editing)}
            aria-label={S.cell(ref)}
            className="min-w-0 flex-1 rounded-md bg-background px-2 py-1 font-mono text-[12.5px] text-foreground ring-1 ring-inset ring-brand-violet/50 outline-none"
          />
        ) : (
          <span className="min-w-0 flex-1 px-2 py-1 font-mono text-[12.5px] [overflow-wrap:anywhere] text-foreground/85">{current || <span className="text-muted-foreground/60">{S.editHint}</span>}</span>
        )}
        {saving && <Loader2 className="size-3.5 animate-spin text-brand-cyan" aria-hidden="true" />}
      </div>
      <div className="overflow-auto outline-none scrollbar-thin focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0} onKeyDown={onKey} role="grid" aria-label={S.label} aria-rowcount={total} aria-colcount={cols}>
        <table className="border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-10 h-7 w-10 border-r border-b border-border/60 bg-muted/60" />
              {Array.from({ length: cols }, (_, x) => (
                <th key={x} className={cn("sticky top-0 h-7 min-w-24 border-r border-b border-border/60 bg-muted/60 px-2 text-[11px] font-medium text-muted-foreground", x === c && "bg-brand-violet/15 text-foreground")}>
                  {columnName(x)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: total }, (_, y) => (
              <tr key={y}>
                <th className={cn("sticky left-0 h-7 w-10 border-r border-b border-border/60 bg-muted/60 px-2 text-right text-[11px] font-medium text-muted-foreground", y === r && "bg-brand-violet/15 text-foreground")}>{y + 1}</th>
                {Array.from({ length: cols }, (_, x) => {
                  const value = rows[y]?.[x] ?? "";
                  const active = y === r && x === c;
                  return (
                    <td
                      key={x}
                      role="gridcell"
                      data-cell={`${columnName(x)}${y + 1}`}
                      aria-selected={active}
                      onClick={() => setSelected([y, x])}
                      onDoubleClick={() => {
                        setSelected([y, x]);
                        setEditing(value);
                      }}
                      className={cn("h-7 max-w-72 cursor-cell border-r border-b border-border/40 px-2 [overflow-wrap:anywhere] text-foreground/90", y === 0 && "font-semibold", active && "relative outline-2 -outline-offset-2 outline-brand-violet")}
                    >
                      {value}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Preview({ a, content, onEditCell }: { a: Artifact; content: string; onEditCell?: (row: number, col: number, value: string) => Promise<void> }) {
  if (a.kind === "document") return <Markdown text={content} />;
  if (a.kind === "code") return <CodeBlock code={content} lang={a.language} />;
  if (a.kind === "html") return <iframe data-html-preview title={a.title} sandbox="" referrerPolicy="no-referrer" srcDoc={content} className="h-[60vh] w-full rounded-xl bg-white ring-1 ring-inset ring-border/70" />;
  if (a.kind === "svg") return <img data-svg-preview alt={a.title} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`} className="mx-auto max-h-[60vh] max-w-full rounded-xl bg-white/95 p-4 ring-1 ring-inset ring-border/70" />;
  if (a.kind === "slides") return <Slides content={content} />;
  return <SheetView content={content} onEditCell={onEditCell} />;
}

function shortcut(): string {
  const nav = globalThis.navigator;
  const mac = /Mac|iPhone|iPad/.test(nav?.platform ?? "") || /Mac OS X/.test(nav?.userAgent ?? "");
  return mac ? "⌘S" : "Ctrl+S";
}

function reason(err: unknown): string | null {
  return err instanceof Error && err.message ? err.message : null;
}

function DockInset({ layer }: { layer: HTMLElement | null }) {
  useEffect(() => {
    if (!layer) return;
    const doc = layer.ownerDocument;
    const tell = () => {
      const canvas = doc.getElementById("world");
      const right = canvas ? canvas.getBoundingClientRect().right - layer.getBoundingClientRect().left : layer.getBoundingClientRect().width;
      announceInset(doc, right);
    };
    tell();
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(tell);
    seen?.observe(layer);
    doc.defaultView?.addEventListener("resize", tell);
    return () => {
      seen?.disconnect();
      doc.defaultView?.removeEventListener("resize", tell);
      announceInset(doc, 0);
    };
  }, [layer]);
  return null;
}

export function ArtifactViewer({ artifact, open, onClose, running = false, docked = false, editable = false, onDeleted, onTouched }: { artifact: Artifact; open: boolean; onClose: () => void; running?: boolean; docked?: boolean; editable?: boolean; onDeleted?: () => void; onTouched?: () => void }) {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const t = useUi();
  const lang = useLang();
  const source = useContext(ArtifactSourceContext);
  const [view, setView] = useState<"preview" | "source">("preview");
  const sourceOnly = artifact.kind === "code";
  const latest = useLatest(artifact, open);
  const [saved, setSaved] = useState<ArtifactSaved | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const content = saved?.content ?? latest.content;
  const state = saved ? "fresh" : latest.state;
  const ask = useAsk();
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const shown = useMemo(() => ({ ...artifact, content, version: saved?.version ?? artifact.version }), [artifact, content, saved]);
  const canChange = editable && !running && !gone && artifact.id !== null && source !== null && (state === "fresh" || state === "local");
  const canEdit = canChange && Boolean(source?.save) && content !== null;
  const canDelete = canChange && Boolean(source?.remove);
  const editing = draft !== null;
  const dirty = editing && draft !== content;
  const meta = editing ? (dirty ? t.artifacts.unsaved : t.artifacts.editing(artifact.title)) : saved ? [metaOf(shown, t), t.artifacts.saved].join(" · ") : viewerMeta(artifact, content, state === "fresh", t, lang);
  const save = async () => {
    if (draft === null || saving || !source?.save || !artifact.id) return;
    if (!dirty) {
      setDraft(null);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const next = await source.save(artifact.id, draft);
      setSaved(next);
      setDraft(null);
      setNotice(t.artifacts.saved);
    } catch (err) {
      setError(reason(err));
    } finally {
      setSaving(false);
    }
  };
  const editCell =
    canChange && artifact.kind === "sheet" && source?.setCell && !editing
      ? async (row: number, col: number, value: string) => {
          setError(null);
          try {
            const next = await source.setCell!(artifact.id!, row, col, value);
            setSaved(next);
          } catch (err) {
            setError(reason(err));
            throw err;
          }
        }
      : undefined;
  const remove = async () => {
    if (!source?.remove || !artifact.id) return;
    setError(null);
    try {
      await source.remove(artifact.id);
      setDeleting(false);
      setGone(true);
      onDeleted?.();
    } catch (err) {
      setDeleting(false);
      setError(reason(err));
    }
  };
  const inner = (
    <>
        <div data-artifact-viewer data-artifact-state={gone ? "gone" : state} data-artifact-editing={editing || undefined} data-artifact-docked={docked || undefined} className={cn("flex min-h-0 flex-col", docked ? "flex-1" : "max-h-[86vh]")}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/70 py-4 pr-16 pl-6">
            <KindIcon kind={artifact.kind} className="size-9" />
            <div className="min-w-[14rem] flex-[1_1_14rem]">
              <DialogTitle className="text-[15px] leading-6 [overflow-wrap:anywhere]">{artifact.title}</DialogTitle>
              <DialogDescription data-artifact-meta className={cn("text-[12px]", dirty && "text-warning")}>
                {gone ? t.artifacts.gone : meta}
              </DialogDescription>
            </div>
            {editing ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <Button size="sm" variant="ghost" data-artifact-cancel onClick={() => setDraft(null)} disabled={saving}>
                  {t.artifacts.cancel}
                </Button>
                <Button size="sm" data-artifact-save onClick={() => void save()} disabled={saving} title={t.artifacts.saveShortcut(shortcut())}>
                  {saving && <Loader2 className="animate-spin" aria-hidden="true" />} {t.artifacts.save}
                </Button>
              </div>
            ) : (
              !gone && (
                <>
                  {!sourceOnly && (
                    <Segmented<"preview" | "source">
                      value={view}
                      onChange={setView}
                      label={t.artifacts.preview}
                      options={[
                        { value: "preview", label: t.artifacts.preview },
                        { value: "source", label: t.artifacts.source },
                      ]}
                    />
                  )}
                  {canEdit && (
                    <Button variant="ghost" size="sm" data-artifact-edit onClick={() => setDraft(content ?? "")}>
                      <Pencil /> {t.artifacts.edit}
                    </Button>
                  )}
                  <CopyContent content={content} />
                  <Downloads a={artifact} content={content} />
                  {canDelete && (
                    <Button variant="ghost" size="icon-sm" data-artifact-delete aria-label={t.artifacts.delete} title={t.artifacts.delete} onClick={() => setDeleting(true)} className="text-muted-foreground hover:text-destructive">
                      <Trash2 />
                    </Button>
                  )}
                </>
              )
            )}
          </div>
          {running && (
            <p data-artifact-writing role="status" className="flex items-center gap-2 border-b border-border/60 bg-brand-cyan/[0.06] px-6 py-2 text-[12px] text-brand-cyan">
              <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" /> {t.artifacts.writing}
            </p>
          )}
          {state === "stale" && !gone && (
            <p data-artifact-stale role="status" className="flex items-center gap-2 border-b border-border/60 bg-warning/[0.06] px-6 py-2 text-[12px] text-warning">
              <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" /> {t.artifacts.staleNote}
            </p>
          )}
          {(error || notice) && (
            <div data-artifact-note={error ? "error" : "notice"} role={error ? "alert" : "status"} className={cn("flex items-center gap-2 border-b border-border/60 px-6 py-2 text-[12px]", error ? "bg-destructive/[0.06] text-destructive" : "bg-success/[0.06] text-success")}>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error ?? notice}</span>
              <Button variant="ghost" size="icon-sm" aria-label={t.common.close} onClick={() => (error ? setError(null) : setNotice(null))} className="size-6 shrink-0 max-md:size-9">
                <X className="size-3" />
              </Button>
            </div>
          )}
          {editing ? (
            <textarea
              data-artifact-draft
              value={draft ?? ""}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault();
                  void save();
                }
              }}
              autoFocus
              spellCheck={artifact.kind === "document"}
              aria-label={artifact.title}
              className={cn("min-h-[50vh] w-full flex-1 resize-none bg-transparent px-6 py-5 text-foreground/90 outline-none scrollbar-thin", artifact.kind === "document" ? "text-[14.5px] leading-[1.75]" : "font-mono text-[12.5px] leading-[1.6] whitespace-pre")}
            />
          ) : (
            <div ref={setBody} data-selectable className="relative min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
              {gone ? (
                <p data-artifact-gone role="status" className="py-10 text-center text-[13px] text-muted-foreground">
                  {t.artifacts.gone}
                </p>
              ) : (
                <>
                  {state === "loading" && content !== null && (
                    <p role="status" className="mb-3 flex items-center gap-2 text-[12px] text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t.artifacts.updating}
                    </p>
                  )}
                  {content === null ? (
                    state === "missing" ? (
                      <p data-artifact-missing role="status" className="py-10 text-center text-[13px] text-muted-foreground">
                        {t.artifacts.unavailable}
                      </p>
                    ) : (
                      <div role="status" className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t.artifacts.updating}
                      </div>
                    )
                  ) : view === "source" && !sourceOnly ? (
                    <CodeBlock code={content} lang={artifact.kind === "document" || artifact.kind === "slides" ? "markdown" : artifact.kind === "sheet" ? "csv" : artifact.kind} wrap />
                  ) : (
                    <Preview a={artifact} content={content} onEditCell={editCell} />
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {ask && !editing && !gone && (
          <SelectionAsk
            root={body}
            label={t.artifacts.ask}
            onAsk={(text) => {
              onClose();
              ask(text, artifact.title);
            }}
          />
        )}
        <AlertDialog open={deleting} onOpenChange={setDeleting}>
          <AlertDialogContent data-artifact-delete-dialog>
            <AlertDialogHeader>
              <AlertDialogTitle>{t.artifacts.deleteTitle}</AlertDialogTitle>
              <AlertDialogDescription className="[overflow-wrap:anywhere]">{t.artifacts.deleteBody(artifact.title)}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t.artifacts.cancel}</AlertDialogCancel>
              <AlertDialogAction
                data-artifact-delete-confirm
                className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
                onClick={(e) => {
                  e.preventDefault();
                  void remove();
                }}
              >
                {t.artifacts.delete}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
    </>
  );
  if (docked) {
    return (
      <>
        <DockInset layer={open ? layer : null} />
        <DialogPrimitive.Root open={open} modal={false} onOpenChange={(o) => !o && !saving && onClose()}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Content
              ref={setLayer}
              onOpenAutoFocus={(e) => e.preventDefault()}
              onCloseAutoFocus={(e) => e.preventDefault()}
              onInteractOutside={(e) => e.preventDefault()}
              onPointerDownCapture={onTouched}
              onKeyDownCapture={onTouched}
              data-artifact-dock
              className="fixed top-4 right-[calc(var(--panel-w)+12px)] bottom-4 z-40 flex w-[min(460px,calc((100%-var(--panel-w))/2))] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl outline-none backdrop-blur-xl motion-reduce:animate-none"
            >
              <FloatingLayerContext.Provider value={layer}>{inner}</FloatingLayerContext.Provider>
              <DialogPrimitive.Close aria-label={t.common.close} className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <X className="size-4" aria-hidden="true" />
              </DialogPrimitive.Close>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </>
    );
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-[960px]">{inner}</DialogContent>
    </Dialog>
  );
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
  const [open, setOpen] = useState<false | "modal" | "docked">(false);
  const [auto, setAuto] = useState(false);
  const autoKey = autoKeyOf(artifact);
  useEffect(() => {
    if (!autoOpen || !autoKey || AUTO_OPENED.has(autoKey)) return;
    AUTO_OPENED.add(autoKey);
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
      <div className="flex w-full max-w-md items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/70" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t.media.loading}
      </div>
    ) : null;
  }
  const streamed = artifact.content ? lineCount(artifact.content) : 0;
  const meta = running ? [t.artifacts.writing, streamed ? t.artifacts.lines(streamed) : null].filter(Boolean).join(" · ") : metaOf(artifact, t);
  const active = running || open !== false;
  return (
    <>
      <button
        type="button"
        data-artifact={artifact.kind}
        data-artifact-version={artifact.version ?? undefined}
        data-artifact-active={active || undefined}
        aria-current={active ? "true" : undefined}
        onClick={() => {
          setAuto(false);
          setOpen(roomy() ? "docked" : "modal");
        }}
        title={t.artifacts.open(artifact.title)}
        className={cn("group flex w-full max-w-md cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-brand-violet/[0.06] ring-brand-violet/50" : "bg-background/40 ring-border/70 hover:bg-accent/40 hover:ring-brand-violet/35")}
      >
        <KindIcon kind={artifact.kind} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{artifact.title || t.artifacts.writing}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            {running && <Loader2 className="size-3 animate-spin text-brand-cyan" aria-hidden="true" />}
            <span data-artifact-meta className="[overflow-wrap:anywhere]">{meta}</span>
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
      </button>
      {open && (
        <ArtifactViewer
          artifact={artifact}
          open
          docked={open === "docked"}
          running={running}
          editable={artifact.id !== null}
          onTouched={auto ? () => setAuto(false) : undefined}
          onClose={() => {
            setAuto(false);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
