import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Code2, Download, FileText, LayoutTemplate, Loader2, Presentation, Shapes, Sheet, type LucideIcon } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { Button } from "../button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../dialog";
import { Segmented } from "../segmented";
import { CodeBlock } from "./code-block";
import { Markdown } from "./markdown";

export type ArtifactKind = "document" | "code" | "html" | "svg" | "slides" | "sheet";

export type Artifact = { title: string; kind: ArtifactKind; content: string; language: string | null };

const ICONS: Record<ArtifactKind, LucideIcon> = { document: FileText, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet };
const EXT: Record<ArtifactKind, string> = { document: "md", code: "txt", html: "html", svg: "svg", slides: "md", sheet: "csv" };
const KINDS = Object.keys(ICONS) as ArtifactKind[];

export function artifactOf(input: string): Artifact | null {
  try {
    const v = JSON.parse(input) as Record<string, unknown>;
    const kind = KINDS.includes(v.kind as ArtifactKind) ? (v.kind as ArtifactKind) : "document";
    const content = typeof v.content === "string" ? v.content : null;
    const title = typeof v.title === "string" && v.title.trim() ? v.title.trim() : null;
    if (content === null || title === null) return null;
    return { title, kind, content, language: typeof v.language === "string" ? v.language : null };
  } catch {
    return null;
  }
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

export function measure(a: Artifact, t: ReturnType<typeof useUi>): string {
  if (a.kind === "document") return t.artifacts.words(a.content.split(/\s+/).filter(Boolean).length);
  if (a.kind === "slides") return t.artifacts.slides(a.content.split(/\n\s*---+\s*\n/).filter((s) => s.trim()).length);
  if (a.kind === "sheet") {
    const rows = rowsOf(a.content).filter((r) => r.some((c) => c.trim()));
    return `${t.artifacts.rows(Math.max(0, rows.length - 1))} · ${t.artifacts.columns(Math.max(0, ...rows.map((r) => r.length)))}`;
  }
  return t.artifacts.lines(lineCount(a.content));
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

function download(a: Artifact) {
  const ext = a.kind === "code" ? (a.language ?? "txt") : EXT[a.kind];
  const blob = new Blob([a.content], { type: a.kind === "html" ? "text/html" : a.kind === "svg" ? "image/svg+xml" : "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${a.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "artifact"}.${ext}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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

function SheetView({ content }: { content: string }) {
  const rows = useMemo(() => rowsOf(content), [content]);
  const [head, ...body] = rows;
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

function Preview({ a }: { a: Artifact }) {
  if (a.kind === "document") return <Markdown text={a.content} />;
  if (a.kind === "code") return <CodeBlock code={a.content} lang={a.language} />;
  if (a.kind === "html") return <iframe data-html-preview title={a.title} sandbox="" srcDoc={a.content} className="h-[60vh] w-full rounded-xl bg-white ring-1 ring-inset ring-border/70" />;
  if (a.kind === "svg") return <img data-svg-preview alt={a.title} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(a.content)}`} className="mx-auto max-h-[60vh] max-w-full rounded-xl bg-white/95 p-4 ring-1 ring-inset ring-border/70" />;
  if (a.kind === "slides") return <Slides content={a.content} />;
  return <SheetView content={a.content} />;
}

export function ArtifactViewer({ artifact, open, onClose }: { artifact: Artifact; open: boolean; onClose: () => void }) {
  const t = useUi();
  const [view, setView] = useState<"preview" | "source">("preview");
  const sourceOnly = artifact.kind === "code";
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[960px]">
        <div data-artifact-viewer className="flex max-h-[86vh] min-h-0 flex-col">
          <div className="flex items-center gap-3 border-b border-border/70 py-4 pr-16 pl-6">
            <KindIcon kind={artifact.kind} className="size-9" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-[15px]">{artifact.title}</DialogTitle>
              <DialogDescription className="text-[12px]">{[t.artifacts.kinds[artifact.kind], artifact.language, measure(artifact, t)].filter(Boolean).join(" · ")}</DialogDescription>
            </div>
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
            <Button variant="outline" size="sm" onClick={() => download(artifact)}>
              <Download /> {t.artifacts.download}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">{view === "source" && !sourceOnly ? <CodeBlock code={artifact.content} lang={artifact.kind === "document" || artifact.kind === "slides" ? "markdown" : artifact.kind === "sheet" ? "csv" : artifact.kind} wrap /> : <Preview a={artifact} />}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ArtifactCard({ artifact, running, loading }: { artifact: Artifact | null; running?: boolean; loading?: boolean }) {
  const t = useUi();
  const [open, setOpen] = useState(false);
  if (!artifact) {
    return loading ? (
      <div className="flex w-full max-w-md items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/70" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t.media.loading}
      </div>
    ) : null;
  }
  const meta = [t.artifacts.kinds[artifact.kind], artifact.kind === "code" ? artifact.language : null, measure(artifact, t)].filter(Boolean).join(" · ");
  return (
    <>
      <button
        type="button"
        data-artifact={artifact.kind}
        onClick={() => setOpen(true)}
        title={t.artifacts.open(artifact.title)}
        className="group flex w-full max-w-md cursor-pointer items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 text-left ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/40 hover:ring-brand-violet/35 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <KindIcon kind={artifact.kind} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium text-foreground/90">{artifact.title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            {running && <Loader2 className="size-3 animate-spin text-brand-cyan" aria-hidden="true" />}
            <span className="truncate">{meta}</span>
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
      </button>
      {open && <ArtifactViewer artifact={artifact} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
