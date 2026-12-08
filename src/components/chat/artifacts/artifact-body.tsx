import { memo } from "react";

import { t } from "@/i18n";
import type { ArtifactKind } from "@/lib/api";
import { Markdown } from "@/components/chat/markdown";
import { CodeLines, useCodeLines } from "@/components/chat/highlighted-code";
import { SheetView, SlidesView } from "./office-views";

export const CodeView = memo(function CodeView({ text, lang }: { text: string; lang: string | null }) {
  const { lines, tokens } = useCodeLines(text, lang);
  const width = String(lines.length).length;
  return (
    <div className="flex min-w-max flex-1 font-mono text-[12.5px] leading-[1.6]">
      <pre aria-hidden="true" className="sticky left-0 shrink-0 border-r border-border/50 bg-card py-4 pr-3 pl-4 text-right text-muted-foreground/60 select-none" style={{ minWidth: `${width + 3}ch` }}>
        {lines.map((_, i) => i + 1).join("\n")}
      </pre>
      <pre data-selectable className="py-4 pr-6 pl-3 whitespace-pre text-foreground/90">
        <CodeLines lines={lines} tokens={tokens} />
      </pre>
    </div>
  );
});

export function svgUrl(source: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}

function sourceLanguage(kind: ArtifactKind, language: string | null): string | null {
  if (kind === "html") return "html";
  if (kind === "svg") return "xml";
  return language;
}

export function ArtifactBody({
  kind,
  language,
  text,
  source,
  title,
  onEditCell,
}: {
  kind: ArtifactKind;
  language: string | null;
  text: string;
  source: boolean;
  title: string;
  onEditCell?: (row: number, col: number, value: string) => Promise<void>;
}) {
  if (kind === "slides" && !source) return <SlidesView text={text} />;
  if (kind === "sheet" && !source) return <SheetView text={text} onEditCell={onEditCell} />;
  if (kind === "slides" || kind === "sheet") return <CodeView text={text} lang={kind === "slides" ? "markdown" : "csv"} />;
  if (kind === "document") {
    return (
      <div data-selectable className="mx-auto w-full max-w-[720px] px-8 py-7">
        <Markdown text={text} document className="text-[15px] leading-[1.75]" />
      </div>
    );
  }
  if (kind === "code" || source) return <CodeView text={text} lang={sourceLanguage(kind, language)} />;
  if (kind === "svg") {
    return (
      <div className="grid min-h-full place-items-center p-8">
        <img src={svgUrl(text)} alt={title} className="max-h-[70vh] max-w-full rounded-lg bg-white p-4 shadow-sm ring-1 ring-border/60" />
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-[420px] flex-col">
      <iframe title={title} sandbox="" srcDoc={text} referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 bg-white" />
      <p className="shrink-0 border-t border-border/60 px-4 py-1.5 text-[11px] text-muted-foreground">{t.chat.artifacts.htmlNote}</p>
    </div>
  );
}
