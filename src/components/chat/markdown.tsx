import { Children, isValidElement, memo, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, Globe } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { openSafe, safeHref } from "@/components/chat/links";
import { useCopy } from "@/components/chat/use-copy";
import { HighlightedCode } from "@/components/chat/highlighted-code";

const REMARK_PLUGINS = [remarkGfm];

function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => (typeof child === "string" || typeof child === "number" ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : ""))
    .join("");
}

function languageOf(node: ReactNode): string | null {
  const child = Children.toArray(node).find((c) => isValidElement<{ className?: string }>(c));
  const className = isValidElement<{ className?: string }>(child) ? (child.props.className ?? "") : "";
  return /language-([\w#+.-]+)/.exec(className)?.[1] ?? null;
}

function CodeBlock({ children }: { children: ReactNode }) {
  const [copied, copy] = useCopy();
  const label = copied ? t.common.copied : t.common.copy;
  const code = textOf(children).replace(/\n$/, "");
  const lang = languageOf(children);
  return (
    <div className="group/code relative my-3">
      <pre className="overflow-x-auto rounded-lg bg-background/70 p-3 pr-10 font-mono text-[12.5px] leading-5 whitespace-pre text-foreground/90 ring-1 ring-inset ring-border/70 scrollbar-thin">
        <code>{lang ? <HighlightedCode code={code} lang={lang} /> : code}</code>
      </pre>
      <button
        type="button"
        onClick={() => copy(code)}
        aria-label={label}
        title={label}
        className="absolute top-2 right-2 grid size-7 cursor-pointer place-items-center rounded-md bg-card/80 text-muted-foreground opacity-0 ring-1 ring-inset ring-border/70 outline-none transition-opacity group-hover/code:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

function ExternalLink({ href, children, title }: { href: string; children: ReactNode; title?: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        openSafe(href);
      }}
      title={title ?? href}
      rel="noreferrer noopener"
      className="cursor-pointer text-brand-cyan underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
    >
      {children}
    </a>
  );
}

const components: Components = {
  p: ({ children }) => <p className="my-2.5 first:mt-0 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: ({ children, href }) => {
    const target = safeHref(href);
    return target ? <ExternalLink href={target}>{children}</ExternalLink> : <span className="text-foreground/90">{children}</span>;
  },
  img: ({ src, alt }) => {
    const target = safeHref(typeof src === "string" ? src : undefined);
    return target ? <ExternalLink href={target}>{alt || t.chat.markdown.image}</ExternalLink> : <span>{alt}</span>;
  },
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
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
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

export function sourceKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return url.trim().replace(/\/+$/, "");
  }
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function citing(sources: ReadonlyMap<string, string>): Components {
  return {
    ...components,
    a: ({ children, href }) => {
      const target = safeHref(href);
      if (!target) return <span className="text-foreground/90">{children}</span>;
      const title = sources.get(sourceKey(target));
      if (title === undefined) return <ExternalLink href={target}>{children}</ExternalLink>;
      return (
        <a
          href={target}
          onClick={(e) => {
            e.preventDefault();
            openSafe(target);
          }}
          title={title ? `${title} · ${domainOf(target)}` : target}
          rel="noreferrer noopener"
          className="mx-0.5 inline-flex max-w-[18rem] translate-y-[-1px] cursor-pointer items-center gap-1 rounded-full bg-brand-cyan/10 px-2 py-px align-baseline text-[12.5px] leading-5 font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25 transition-colors hover:bg-brand-cyan/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Globe className="size-3 shrink-0" />
          <span className="truncate">{children}</span>
        </a>
      );
    },
  };
}

const documentComponents: Components = {
  ...components,
  h1: ({ children }) => <h1 className="mt-7 mb-3 text-[24px] leading-tight font-semibold tracking-tight text-foreground first:mt-0">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-6 mb-2.5 text-[19px] leading-snug font-semibold text-foreground first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-5 mb-2 text-[16.5px] font-semibold text-foreground first:mt-0">{children}</h3>,
  p: ({ children }) => <p className="my-3.5 first:mt-0 last:mb-0">{children}</p>,
};

const BLOCK_START = /^\s*([-*+]\s|\d+[.)]\s|#{1,6}\s|>|```|~~~|\||([-*_])\s*\2\s*\2)/;
const OWN_LINE = /^\s*(#{1,6}\s|```|~~~|\|)/;

function hardBreaks(text: string): string {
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

export const Markdown = memo(function Markdown({ text, className, document, sources }: { text: string; className?: string; document?: boolean; sources?: ReadonlyMap<string, string> }) {
  const cited = useMemo(() => (sources && sources.size > 0 ? citing(sources) : null), [sources]);
  return (
    <div className={cn("text-[14.5px] leading-[1.7] text-foreground/90 [overflow-wrap:anywhere]", className)}>
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={document ? documentComponents : (cited ?? components)} skipHtml>
        {document ? hardBreaks(text) : text}
      </ReactMarkdown>
    </div>
  );
});
