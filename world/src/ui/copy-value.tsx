import { CopyButton } from "./chat/controls";
import { cn } from "./utils";

export function ValueRow({ label, value, secret = false, nowrap = false }: { label: string; value: string; secret?: boolean; nowrap?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-background/50 py-1.5 pr-1.5 pl-3 ring-1 ring-inset ring-border/60">
      <span className="w-[112px] shrink-0 text-[12px] text-muted-foreground">{label}</span>
      <code data-selectable title={value} className={cn("min-w-0 flex-1 font-mono text-[12.5px] text-foreground", nowrap ? "truncate whitespace-nowrap" : "[overflow-wrap:anywhere]", secret && "text-brand-lavender")}>{value}</code>
      <CopyButton variant="label" text={value} className="h-7 shrink-0 px-2 text-[12px]" />
    </div>
  );
}
