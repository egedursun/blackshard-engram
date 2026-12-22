import { useRef, type ChangeEvent } from "react";
import { Check, Copy, X } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useCopy } from "@/components/chat/use-copy";
import { CodeLines, HighlightedCode, useCodeLines } from "@/components/chat/highlighted-code";

const TEXT = "font-mono text-[12.5px] leading-5";

export function CodeBlock({ code, lang, wrap = false, className }: { code: string; lang: string | null; wrap?: boolean; className?: string }) {
  const [copied, copy, failed] = useCopy();
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  return (
    <div className={cn("group/code relative", className)}>
      <pre className={cn("overflow-x-auto rounded-lg bg-background/70 p-3 pr-10 text-foreground/90 max-md:pr-3 ring-1 ring-inset ring-border/70 scrollbar-thin", TEXT, wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre")}>
        <code>{lang ? <HighlightedCode code={code} lang={lang} /> : code}</code>
      </pre>
      <button
        type="button"
        onClick={() => copy(code)}
        aria-label={label}
        title={label}
        className={cn("absolute top-2 right-2 grid size-7 cursor-pointer place-items-center rounded-md bg-card/80 text-muted-foreground opacity-0 ring-1 ring-inset ring-border/70 outline-none transition-opacity group-hover/code:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring max-md:static max-md:ml-auto max-md:flex max-md:h-11 max-md:w-fit max-md:gap-1.5 max-md:bg-transparent max-md:px-2 max-md:text-[12px] max-md:opacity-100 max-md:ring-0", failed && "opacity-100")}
      >
        {failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
        <span aria-hidden="true" className="md:hidden">{label}</span>
      </button>
      {failed && (
        <span role="alert" className="absolute top-2.5 right-11 max-md:hidden rounded-md bg-card/90 px-1.5 py-0.5 text-[11.5px] text-destructive ring-1 ring-inset ring-destructive/30">
          {t.common.copyFailed}
        </span>
      )}
    </div>
  );
}

export function CodeField({
  id,
  value,
  onChange,
  lang,
  label,
  placeholder,
  rows = 3,
  invalid = false,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  lang: string;
  label: string;
  placeholder?: string;
  rows?: number;
  invalid?: boolean;
}) {
  const { lines, tokens } = useCodeLines(value, lang);
  const shadow = useRef<HTMLPreElement>(null);
  const follow = (e: { currentTarget: HTMLTextAreaElement }) => {
    if (shadow.current) {
      shadow.current.scrollTop = e.currentTarget.scrollTop;
      shadow.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };
  return (
    <div className={cn("relative overflow-hidden rounded-lg bg-background/70 ring-1 ring-inset focus-within:ring-2", invalid ? "ring-destructive/50 focus-within:ring-destructive/60" : "ring-border/70 focus-within:ring-ring")}>
      <pre ref={shadow} aria-hidden="true" className={cn("pointer-events-none absolute inset-0 m-0 overflow-hidden px-3 py-2.5 whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]", TEXT)}>
        <CodeLines lines={lines} tokens={tokens} />
        {"\n"}
      </pre>
      <textarea
        id={id}
        value={value}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
        onScroll={follow}
        rows={rows}
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        className={cn("relative block w-full resize-y bg-transparent px-3 py-2.5 whitespace-pre-wrap text-transparent caret-foreground outline-none [overflow-wrap:anywhere] selection:bg-brand-violet/35 placeholder:text-muted-foreground/70", TEXT)}
      />
    </div>
  );
}
