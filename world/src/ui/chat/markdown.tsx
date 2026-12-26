import { memo, useEffect, useMemo, useReducer, type ReactNode } from "react";

import { cn } from "../utils";
import type { FileRef } from "./files";
import { Files } from "./markdown-files";
import { sourceKey, useCites } from "./sources";

const NO_FILES: readonly FileRef[] = [];

const WRAPPED = /[ \t]?\(\s*(\[[^\]\n]+\]\((https?:\/\/[^)\s]+)\))\s*\)/g;

export function unwrapCitations(text: string, cites: ReadonlyMap<string, string>): string {
  if (!cites.size) return text;
  return text.replace(WRAPPED, (whole, link: string, url: string) => (cites.has(sourceKey(url)) ? `${/^[ \t]/.test(whole) ? " " : ""}${link}` : whole));
}

export function splitBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
    if (mark && (fence === null || mark.startsWith(fence[0]))) fence = fence === null ? mark : null;
    if (fence === null && !mark && line.trim() === "" && current.length) {
      blocks.push(current.join("\n"));
      current = [];
      continue;
    }
    if (line.trim() !== "" || current.length) current.push(line);
  }
  if (current.length) blocks.push(current.join("\n"));
  return joinContinued(blocks);
}

const REFERENCE = /^\s{0,3}\[[^\]\n]+\]:\s*\S/m;
const BULLET = /^\s{0,3}[-*+]\s/;
const NUMBERED = /^\s{0,3}\d{1,9}[.)]\s/;

function listOf(line: string): "bullet" | "numbered" | null {
  return BULLET.test(line) ? "bullet" : NUMBERED.test(line) ? "numbered" : null;
}

function joinContinued(blocks: string[]): string[] {
  if (blocks.some((b) => REFERENCE.test(b))) return blocks.length ? [blocks.join("\n\n")] : blocks;
  const out: string[] = [];
  for (const block of blocks) {
    const prev = out[out.length - 1];
    if (prev !== undefined && !/^\s{0,3}(`{3,}|~{3,})/.test(block)) {
      const first = block.split("\n", 1)[0];
      const kind = listOf(first);
      const prevKind = prev.split("\n").map(listOf).filter(Boolean).pop() ?? null;
      if (/^(\t| {2,})\S/.test(first) && prevKind !== null) {
        out[out.length - 1] = `${prev}\n\n${block}`;
        continue;
      }
      if (kind !== null && kind === prevKind && listOf(prev.split("\n", 1)[0]) === kind) {
        out[out.length - 1] = `${prev}\n\n${block}`;
        continue;
      }
    }
    out.push(block);
  }
  return out;
}

type BlockView = (props: { text: string }) => ReactNode;

let View: BlockView | null = null;
const waiting = new Set<() => void>();

export const markdownReady: Promise<void> = import("./markdown-blocks").then((m) => {
  View = m.MarkdownBlock;
  for (const wake of waiting) wake();
  waiting.clear();
});

const Block = memo(function Block({ text }: { text: string }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const Ready = View;
  useEffect(() => {
    if (Ready) return;
    if (View) {
      redraw();
      return;
    }
    waiting.add(redraw);
    return () => {
      waiting.delete(redraw);
    };
  }, [Ready]);
  return Ready ? <Ready text={text} /> : <p className="my-2.5 whitespace-pre-wrap first:mt-0 last:mb-0">{text}</p>;
});

const BLOCK_START = /^\s*([-*+]\s|\d+[.)]\s|#{1,6}\s|>|```|~~~|\||([-*_])\s*\2\s*\2)/;
const OWN_LINE = /^\s*(#{1,6}\s|```|~~~|\|)/;

export function hardBreaks(text: string): string {
  let fenced = false;
  return text
    .split("\n")
    .map((line, i, all) => {
      const fence = /^\s*(```|~~~)/.test(line);
      if (fence) fenced = !fenced;
      const next = all[i + 1];
      const joins = !fenced && !fence && line.trim() !== "" && !OWN_LINE.test(line) && next !== undefined && next.trim() !== "" && !BLOCK_START.test(next);
      return joins ? `${line.replace(/\s+$/, "")}\\` : line;
    })
    .join("\n");
}

export const Markdown = memo(function Markdown({ text, files = NO_FILES, className, breaks = false, children }: { text: string; files?: readonly FileRef[]; className?: string; breaks?: boolean; children?: ReactNode }) {
  const cites = useCites();
  const shown = useMemo(() => unwrapCitations(breaks ? hardBreaks(text) : text, cites), [text, cites, breaks]);
  const blocks = useMemo(() => splitBlocks(shown), [shown]);
  return (
    <Files.Provider value={files}>
      <div data-selectable className={cn("text-[14.5px] leading-[1.7] text-foreground/90 [overflow-wrap:anywhere] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0", className)}>
        {blocks.map((block, i) => (
          <Block key={i} text={block} />
        ))}
        {children}
      </div>
    </Files.Provider>
  );
});
