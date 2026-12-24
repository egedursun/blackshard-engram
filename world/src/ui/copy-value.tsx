import { Check, Copy, X } from "lucide-react";

import { useCopy } from "./chat/use-copy";
import { useUi } from "./i18n";
import { cn } from "./utils";
import { Button } from "./button";

export function CopyButton({ text, className }: { text: string; className?: string }) {
  const t = useUi();
  const [copied, copy, failed] = useCopy();
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  return (
    <Button type="button" variant="ghost" size="sm" className={cn("h-7 shrink-0 gap-1.5 px-2 text-[12px]", failed && "text-destructive", className)} onClick={() => copy(text)} aria-label={label}>
      {failed ? <X className="size-3.5" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      <span role={failed ? "alert" : undefined}>{label}</span>
    </Button>
  );
}

export function ValueRow({ label, value, secret = false, nowrap = false }: { label: string; value: string; secret?: boolean; nowrap?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-background/50 py-1.5 pr-1.5 pl-3 ring-1 ring-inset ring-border/60">
      <span className="w-[112px] shrink-0 text-[12px] text-muted-foreground">{label}</span>
      <code data-selectable title={value} className={cn("min-w-0 flex-1 font-mono text-[12.5px] text-foreground", nowrap ? "truncate whitespace-nowrap" : "[overflow-wrap:anywhere]", secret && "text-brand-lavender")}>{value}</code>
      <CopyButton text={value} />
    </div>
  );
}
