import { Children, createContext, isValidElement, memo, useContext, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { CodeBlock } from "./code-block";
import { DrawingCard, FileCard, SongCard } from "./media";
import { fileOf, safeLink, type FileRef } from "./files";
import { CitationLink, sourceKey, useCitation, useCites } from "./sources";
import { LinkFailed, useOpenLink } from "./open-link";
import { ImageIcon } from "lucide-react";

const REMARK_PLUGINS = [remarkGfm];

const Files = createContext<readonly FileRef[]>([]);

function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => (typeof child === "string" || typeof child === "number" ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : ""))
    .join("");
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  const link = useOpenLink();
  return (
    <>
      <a href={href} onClick={link.onClick(href)} target="_blank" rel="noopener noreferrer nofollow" title={href} className="cursor-pointer text-brand-cyan underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">
        {children}
      </a>
      <LinkFailed show={link.failed === href} className="ml-1.5" />
    </>
  );
}

function ImageLink({ href, alt }: { href: string; alt: string }) {
  const t = useUi();
  const link = useOpenLink();
  return (
    <>
      <a
        data-image-link
        href={href}
        onClick={link.onClick(href)}
        target="_blank"
        rel="noopener noreferrer nofollow"
        title={href}
        className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-background/50 px-2 py-0.5 align-baseline text-[13px] text-brand-cyan ring-1 ring-inset ring-border/60 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="[overflow-wrap:anywhere]">{t.links.image(alt)}</span>
      </a>
      <LinkFailed show={link.failed === href} className="ml-1.5" />
    </>
  );
}

function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const cited = useCitation(href);
  if (cited === undefined) return <ExternalLink href={href}>{children}</ExternalLink>;
  return (
    <CitationLink href={href} title={cited}>
      {children}
    </CitationLink>
  );
}

function FileLink({ href, label, image }: { href: string; label: string; image: boolean }) {
  const files = useContext(Files);
  const file = fileOf(href, files);
  if (!file) return <span>{label}</span>;
  const kind = image && file.kind === "document" ? "image" : file.kind;
  const name = kind === "document" ? file.name : label && !/^(mp3|wav|png|jpe?g|webp|gif)$/i.test(label) ? label : file.name;
  if (kind === "image") return <DrawingCard id={file.file_id} url={file.url} name={name} size={file.size || undefined} />;
  if (kind === "audio") return <SongCard url={file.url} name={name} size={file.size || undefined} />;
  return <FileCard url={file.url} probe name={file.name} size={file.size || undefined} mime={file.mime} note={label && label !== file.name && label.toUpperCase() !== (file.name.split(".").pop() ?? "").toUpperCase() ? label : undefined} />;
}

function TaskBox({ checked }: { checked: boolean }) {
  const t = useUi();
  return <input type="checkbox" checked={checked} readOnly disabled aria-label={checked ? t.markdown.done : t.markdown.todo} className="mr-1.5 size-3.5 translate-y-px accent-[var(--brand-violet)]" />;
}

function languageOf(node: ReactNode): string | null {
  const child = Children.toArray(node).find((c) => isValidElement<{ className?: string }>(c));
  const className = isValidElement<{ className?: string }>(child) ? (child.props.className ?? "") : "";
  return /language-([\w#+.-]+)/.exec(className)?.[1] ?? null;
}

function Img({ src, alt }: { src?: unknown; alt?: string }) {
  const t = useUi();
  const target = safeLink(typeof src === "string" ? src : undefined);
  if (target && target.startsWith("/api/files/")) return <FileLink href={target} label={alt ?? ""} image />;
  if (target && /^https?:/i.test(target)) return <ImageLink href={target} alt={alt ?? ""} />;
  return <span>{alt || t.markdown.image}</span>;
}

const components: Components = {
  p: ({ children }) => <p className="my-2.5 first:mt-0 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: ({ children, href }) => {
    const target = safeLink(href);
    if (!target) return <span className="text-foreground/90">{children}</span>;
    if (target.startsWith("/api/files/")) return <FileLink href={target} label={textOf(children)} image={false} />;
    return <WebLink href={target}>{children}</WebLink>;
  },
  img: ({ src, alt }) => <Img src={src} alt={alt} />,
  ul: ({ children }) => <ul className="my-2.5 list-disc space-y-1 pl-5 marker:text-muted-foreground">{children}</ul>,
  ol: ({ children }) => <ol className="my-2.5 list-decimal space-y-1 pl-5 marker:text-muted-foreground">{children}</ol>,
  li: ({ children }) => <li className="pl-1">{children}</li>,
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-[16px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15.5px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h3: ({ children }) => <h3 className="mt-3 mb-1.5 text-[15px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h4: ({ children }) => <h3 className="mt-3 mb-1.5 text-[14.5px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h5: ({ children }) => <h3 className="mt-3 mb-1.5 text-[14.5px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h6: ({ children }) => <h3 className="mt-3 mb-1.5 text-[14.5px] font-semibold text-foreground first:mt-0">{children}</h3>,
  blockquote: ({ children }) => <blockquote className="my-3 border-l-2 border-brand-violet/60 pl-3 text-foreground/80">{children}</blockquote>,
  code: ({ children, className }) => <code className={cn("rounded bg-background/70 px-1 py-0.5 font-mono text-[12.5px] ring-1 ring-inset ring-border/60", className)}>{children}</code>,
  pre: ({ children }) => <CodeBlock code={textOf(children).replace(/\n$/, "")} lang={languageOf(children)} className="my-3" />,
  hr: () => <hr className="my-4 border-border/70" />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto scrollbar-thin">
      <table className="w-full border-collapse text-[13.5px]">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="min-w-[7rem] border-b border-border px-2 py-1.5 text-left font-medium text-foreground">{children}</th>,
  td: ({ children }) => <td className="min-w-[7rem] border-b border-border/50 px-2 py-1.5 align-top">{children}</td>,
  input: ({ checked, type }) => (type === "checkbox" ? <TaskBox checked={Boolean(checked)} /> : null),
};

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

const Block = memo(function Block({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components} skipHtml>
      {text}
    </ReactMarkdown>
  );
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
