import { Children, createContext, isValidElement, memo, useContext, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { AudioLines, Download } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { CodeBlock } from "./code-block";
import { fileOf, safeLink, type FileRef } from "./files";

const REMARK_PLUGINS = [remarkGfm];

const Files = createContext<readonly FileRef[]>([]);

function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => (typeof child === "string" || typeof child === "number" ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : ""))
    .join("");
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" title={href} className="cursor-pointer text-brand-cyan underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">
      {children}
    </a>
  );
}

function ImageFile({ file, label }: { file: FileRef; label: string }) {
  return <img data-file="image" src={file.url} alt={label || file.name} loading="lazy" className="my-3 max-h-80 max-w-full rounded-xl bg-muted object-contain ring-1 ring-inset ring-white/10" />;
}

function AudioFile({ file, label }: { file: FileRef; label: string }) {
  return (
    <span data-file="audio" className="my-2 flex max-w-sm items-center gap-3 rounded-xl bg-background/50 py-2 pr-2 pl-2.5 ring-1 ring-inset ring-border/70">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender">
        <AudioLines className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] text-foreground/90">{label || file.name}</span>
        <audio controls preload="none" src={file.url} className="mt-1 h-8 w-full" />
      </span>
    </span>
  );
}

function DocumentFile({ file, label }: { file: FileRef; label: string }) {
  const t = useUi();
  return (
    <a
      data-file="document"
      href={file.url}
      download={file.name}
      title={`${t.markdown.download}: ${file.name}`}
      className="mx-0.5 inline-flex max-w-[18rem] translate-y-[-1px] cursor-pointer items-center gap-1.5 rounded-full bg-brand-violet/10 px-2.5 py-0.5 align-baseline text-[12.5px] leading-5 font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/30 transition-colors hover:bg-brand-violet/[0.16] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Download className="size-3 shrink-0" />
      <span className="truncate">{label || file.name}</span>
    </a>
  );
}

function FileLink({ href, label, image }: { href: string; label: string; image: boolean }) {
  const files = useContext(Files);
  const file = fileOf(href, files);
  if (!file) return <span>{label}</span>;
  const kind = image && file.kind === "document" ? "image" : file.kind;
  if (kind === "image") return <ImageFile file={file} label={label} />;
  if (kind === "audio") return <AudioFile file={file} label={label} />;
  return <DocumentFile file={file} label={label} />;
}

function Img({ src, alt }: { src?: unknown; alt?: string }) {
  const t = useUi();
  const target = safeLink(typeof src === "string" ? src : undefined);
  if (target && target.startsWith("/api/files/")) return <FileLink href={target} label={alt ?? ""} image />;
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
    return <ExternalLink href={target}>{children}</ExternalLink>;
  },
  img: ({ src, alt }) => <Img src={src} alt={alt} />,
  ul: ({ children }) => <ul className="my-2.5 list-disc space-y-1 pl-5 marker:text-muted-foreground">{children}</ul>,
  ol: ({ children }) => <ol className="my-2.5 list-decimal space-y-1 pl-5 marker:text-muted-foreground">{children}</ol>,
  li: ({ children }) => <li className="pl-1">{children}</li>,
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-[16px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15.5px] font-semibold text-foreground first:mt-0">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1.5 text-[15px] font-semibold text-foreground first:mt-0">{children}</h4>,
  h4: ({ children }) => <h4 className="mt-3 mb-1.5 text-[14.5px] font-semibold text-foreground first:mt-0">{children}</h4>,
  h5: ({ children }) => <h4 className="mt-3 mb-1.5 text-[14.5px] font-semibold text-foreground first:mt-0">{children}</h4>,
  h6: ({ children }) => <h4 className="mt-3 mb-1.5 text-[14.5px] font-semibold text-foreground first:mt-0">{children}</h4>,
  blockquote: ({ children }) => <blockquote className="my-3 border-l-2 border-brand-violet/60 pl-3 text-foreground/80">{children}</blockquote>,
  code: ({ children, className }) => <code className={cn("rounded bg-background/70 px-1 py-0.5 font-mono text-[12.5px] ring-1 ring-inset ring-border/60", className)}>{children}</code>,
  pre: ({ children }) => <CodeBlock code={textOf(children).replace(/\n$/, "")} className="my-3" />,
  hr: () => <hr className="my-4 border-border/70" />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto scrollbar-thin">
      <table className="w-full border-collapse text-[13.5px]">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-border px-2 py-1.5 text-left font-medium text-foreground">{children}</th>,
  td: ({ children }) => <td className="border-b border-border/50 px-2 py-1.5 align-top">{children}</td>,
  input: ({ checked, type }) => (type === "checkbox" ? <input type="checkbox" checked={Boolean(checked)} readOnly disabled className="mr-1.5 size-3.5 translate-y-px accent-[var(--brand-violet)]" /> : null),
};

const NO_FILES: readonly FileRef[] = [];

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
  return blocks;
}

const Block = memo(function Block({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components} skipHtml>
      {text}
    </ReactMarkdown>
  );
});

export const Markdown = memo(function Markdown({ text, files = NO_FILES, className, children }: { text: string; files?: readonly FileRef[]; className?: string; children?: ReactNode }) {
  const blocks = useMemo(() => splitBlocks(text), [text]);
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
