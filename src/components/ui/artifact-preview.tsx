import { useMemo, useState } from "react";
import { ArrowUpRight, ChevronDown, Code2, FileText, LayoutTemplate, Presentation, Shapes, Sheet, type LucideIcon } from "lucide-react";

import type { ArtifactKind } from "@/lib/api";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { ArtifactBody, CodeView } from "@/components/chat/artifacts/artifact-body";
import { SheetView, parseRows } from "@/components/chat/artifacts/office-views";

const ICONS: Record<string, LucideIcon> = { document: FileText, code: Code2, html: LayoutTemplate, svg: Shapes, slides: Presentation, sheet: Sheet };
const SHEET_ROWS = 8;
const CODE_LINES = 12;

export function pieceLabel(kind: string, language: string | null): string {
  const base = t.human.pieceKinds[kind] ?? kind;
  return kind === "code" && language ? `${base} · ${language.charAt(0).toUpperCase()}${language.slice(1)}` : base;
}

export function ArtifactPreview({ kind, language, title, text, onOpenArchive, className }: { kind: string; language: string | null; title: string; text: string; onOpenArchive?: () => void; className?: string }) {
  const P = t.human.piece;
  const [open, setOpen] = useState(false);
  const Icon = ICONS[kind] ?? FileText;
  const lines = useMemo(() => text.split(/\r?\n/), [text]);
  const rows = useMemo(() => (kind === "sheet" ? parseRows(text).filter((r) => r.some((c) => c.trim() !== "")) : []), [kind, text]);
  const columns = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const dataRows = Math.max(0, rows.length - 1);
  const stats = kind === "sheet" ? `${P.columns(columns)} · ${P.rows(dataRows)}` : kind === "code" || kind === "html" || kind === "svg" ? P.lines(lines.length) : null;
  const hiddenRows = kind === "sheet" && !open ? Math.max(0, dataRows - SHEET_ROWS) : 0;
  const hiddenLines = kind === "code" && !open ? Math.max(0, lines.length - CODE_LINES) : 0;
  const clamped = (kind === "document" || kind === "slides") && !open;
  const shownText = kind === "sheet" && !open ? lines.slice(0, SHEET_ROWS + 1).join("\n") : kind === "code" && !open ? lines.slice(0, CODE_LINES).join("\n") : text;
  const more = hiddenRows > 0 || hiddenLines > 0 || ((kind === "document" || kind === "slides") && text.length > 600);

  return (
    <section aria-label={title} className={cn("w-fit max-w-full min-w-[min(100%,360px)] overflow-hidden rounded-xl bg-card/40 ring-1 ring-inset ring-border/70", className)}>
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-2">
        <Icon className="size-4 shrink-0 text-brand-lavender" aria-hidden="true" />
        <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
          <span className="font-medium text-foreground/90">{pieceLabel(kind, language)}</span>
          {stats && <> · {stats}</>}
        </span>
        {onOpenArchive && (
          <Button variant="ghost" size="sm" onClick={onOpenArchive} title={P.editInArchive} className="ml-auto h-7 shrink-0 gap-1 px-2 text-[12px]">
            {t.post.fields.openInArchive}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Button>
        )}
      </header>
      <div className={cn("relative overflow-auto scrollbar-thin", clamped && "max-h-56 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]", kind === "html" && "h-72", kind === "svg" && "max-h-72")}>
        {kind === "sheet" ? <SheetView text={shownText} /> : kind === "code" ? <CodeView text={shownText} lang={language} /> : <ArtifactBody kind={kind as ArtifactKind} language={language} text={text} source={false} title={title} />}
      </div>
      {more && (
        <footer className="flex items-center justify-between gap-3 border-t border-border/60 px-3.5 py-1.5 text-[12px] text-muted-foreground">
          <span>{hiddenRows > 0 ? P.moreRows(hiddenRows) : hiddenLines > 0 ? P.moreLines(hiddenLines) : ""}</span>
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="h-7 gap-1 px-2 text-[12px]">
            {open ? P.showLess : P.showAll}
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
          </Button>
        </footer>
      )}
    </section>
  );
}
