import { memo, useEffect, useMemo, useReducer, type ComponentType, type ReactNode } from "react";

import { FileLink } from "./file-link";
import type { FileRef } from "./files";
import { Files } from "./markdown-files";
import { useLang } from "../i18n";
import { useCites } from "./sources";

const NO_FILES: readonly FileRef[] = [];

type View = ComponentType<{ text: string; className?: string; breaks?: boolean; sources?: ReadonlyMap<string, string> }>;

let Ready: View | null = null;
const waiting = new Set<() => void>();

export const markdownReady: Promise<void> = import("./markdown-blocks").then((m) => {
  Ready = m.Markdown;
  for (const wake of waiting) wake();
  waiting.clear();
});

function useReady(): View | null {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const view = Ready;
  useEffect(() => {
    if (view) return;
    if (Ready) {
      redraw();
      return;
    }
    waiting.add(redraw);
    return () => {
      waiting.delete(redraw);
    };
  }, [view]);
  return view;
}

export type Part = { text: string } | { href: string; label: string; image: boolean };

const FILE_LINK = /(!?)\[([^\]\n]*)\]\((\/api\/files\/[A-Za-z0-9_-]+)\)/g;

export function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (const m of text.matchAll(FILE_LINK)) {
    const before = text.slice(from, m.index).replace(/\s+$/, "");
    if (before.trim()) parts.push({ text: before });
    parts.push({ href: m[3], label: m[2], image: m[1] === "!" });
    from = m.index + m[0].length;
  }
  const rest = text.slice(from).replace(/^\s+/, "");
  if (rest.trim() || !parts.length) parts.push({ text: from ? rest : text });
  return parts;
}

export const Markdown = memo(function Markdown({ text, files = NO_FILES, className, breaks = false, children }: { text: string; files?: readonly FileRef[]; className?: string; breaks?: boolean; children?: ReactNode }) {
  const cites = useCites();
  const lang = useLang();
  const parts = useMemo(() => partsOf(text), [text]);
  const View = useReady();
  return (
    <Files.Provider value={files}>
      <div data-selectable data-markdown>
        {parts.map((part, i) =>
          "text" in part ? (
            View ? (
              <View key={`${lang}${i}`} text={part.text} className={className} breaks={breaks} sources={cites} />
            ) : (
              <p key={i} className="my-2.5 whitespace-pre-wrap text-[14.5px] leading-[1.7] text-foreground/90 [overflow-wrap:anywhere]">
                {part.text}
              </p>
            )
          ) : (
            <FileLink key={i} href={part.href} label={part.label} image={part.image} />
          ),
        )}
        {children}
      </div>
    </Files.Provider>
  );
});
