import { Check, Copy, X } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { useCopy } from "./use-copy";

const TEXT = "font-mono text-[12.5px] leading-5";

export function CodeBlock({ code, className }: { code: string; className?: string }) {
  const t = useUi();
  const [copied, copy, failed] = useCopy();
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  return (
    <div className={cn("group/code relative", className)}>
      <pre data-selectable className={cn("overflow-x-auto rounded-lg bg-background/70 p-3 pr-10 whitespace-pre text-foreground/90 ring-1 ring-inset ring-border/70 scrollbar-thin", TEXT)}>
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={() => copy(code)}
        aria-label={label}
        title={label}
        className={cn("absolute top-2 right-2 grid size-7 cursor-pointer place-items-center rounded-md bg-card/80 text-muted-foreground opacity-0 ring-1 ring-inset ring-border/70 outline-none transition-opacity group-hover/code:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring", failed && "opacity-100")}
      >
        {failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}
