import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { HighlightedCode } from "./highlighted-code";
import { useCopy } from "./use-copy";

const TEXT = "font-mono text-[12.5px] leading-5";

export function CodeBlock({ code, lang = null, wrap = false, className, body }: { code: string; lang?: string | null; wrap?: boolean; className?: string; body?: ReactNode }) {
  const t = useUi();
  const [copied, copy, failed] = useCopy();
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  const pre = useRef<HTMLPreElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = pre.current;
    if (!el || wrap) return;
    const check = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 2);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      observer?.disconnect();
    };
  }, [code, wrap]);
  return (
    <div className={cn("group/code relative", className)}>
      {lang && (
        <span data-lang className="pointer-events-none absolute top-0 left-0 rounded-tl-lg rounded-br-md bg-foreground/[0.05] px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
          {lang}
        </span>
      )}
      <pre ref={pre} data-selectable tabIndex={0} className={cn("overflow-x-auto rounded-lg bg-background/70 p-3 pr-10 text-foreground/90 ring-1 ring-inset ring-border/70 scrollbar-thin", lang && "pt-8", TEXT, wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre")}>
        <code>{body ?? (lang ? <HighlightedCode code={code} lang={lang} /> : code)}</code>
      </pre>
      {more && <span data-scroll-cue aria-hidden="true" className="pointer-events-none absolute inset-y-px right-px w-10 rounded-r-lg bg-gradient-to-l from-background to-transparent" />}
      <button
        type="button"
        onClick={() => copy(code)}
        aria-label={label}
        title={label}
        className={cn("absolute top-2 right-2 grid size-7 cursor-pointer place-items-center rounded-md bg-card/80 text-muted-foreground opacity-60 ring-1 ring-inset ring-border/70 outline-none transition-opacity group-hover/code:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring", failed && "opacity-100")}
      >
        {failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}
