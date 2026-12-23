import type { ReactNode } from "react";
import { ArrowDown, Check, ChevronUp, Copy, X } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { Tip } from "../tip";
import { useCopy } from "./use-copy";

export function IconButton({ label, onClick, children, active, disabled, tone, className }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; tone?: "danger"; className?: string }) {
  return (
    <Tip content={label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        disabled={disabled}
        className={cn(
          "grid size-7 cursor-pointer place-items-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active ? "bg-brand-violet/15 text-brand-lavender" : tone === "danger" ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          className,
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

export function CopyButton({ text }: { text: string }) {
  const t = useUi();
  const [copied, copy, failed] = useCopy();
  return (
    <>
      <IconButton label={failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy} onClick={() => copy(text)}>
        {failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </IconButton>
      {failed && (
        <span role="alert" className="text-[11.5px] text-destructive">
          {t.common.copyFailed}
        </span>
      )}
    </>
  );
}

export function OlderButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" data-action="older" onClick={onClick} className="flex cursor-pointer items-center gap-1.5 rounded-full bg-background/50 px-3 py-1 text-[12px] font-medium text-muted-foreground ring-1 ring-inset ring-border/60 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      <ChevronUp className="size-3.5" /> {label}
    </button>
  );
}

export function JumpToLatest({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-popover px-3 text-[12px] whitespace-nowrap text-foreground/90 shadow-lg ring-1 ring-inset ring-border outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <ArrowDown className="size-3.5" /> {label}
    </button>
  );
}
