import type { ReactNode } from "react";
import { ArrowDown, Check, ChevronUp, Copy, X } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { Tip } from "../tip";
import { TipLabel } from "../kbd";
import { Button } from "../button";
import { useCopy, type CopySource } from "./use-copy";

export function IconButton({ label, onClick, children, active, disabled, tone, className, keys }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; tone?: "danger"; className?: string; keys?: string[] }) {
  return (
    <Tip content={keys?.length ? <TipLabel label={label} keys={keys} /> : label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        disabled={disabled}
        className={cn(
          "hit-44 relative grid size-7 cursor-pointer place-items-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          active ? "bg-brand-violet/15 text-brand-lavender" : tone === "danger" ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          className,
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

type DataProps = { [key: `data-${string}`]: string | boolean | undefined };

export function CopyButton({ text, variant = "icon", label, disabled, className, ...data }: { text: CopySource | null; variant?: "icon" | "label"; label?: string; disabled?: boolean; className?: string } & DataProps) {
  const t = useUi();
  const [copied, copy, failed, busy] = useCopy();
  const state = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  const icon = failed ? <X className="size-3.5 text-destructive" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />;
  const press = () => text !== null && copy(text);
  if (variant === "label") {
    return (
      <Button type="button" variant="ghost" size="sm" {...data} disabled={disabled || busy || text === null} onClick={press} aria-label={label} aria-live="polite" className={cn("gap-1.5", failed && "text-destructive", className)}>
        {icon}
        <span role={failed ? "alert" : undefined}>{state}</span>
      </Button>
    );
  }
  return (
    <>
      <IconButton label={label && !copied && !failed ? label : state} onClick={press} disabled={disabled || busy || text === null} className={className}>
        {icon}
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

export function JumpToLatest({ label, onClick, unread = false, className }: { label: string; onClick: () => void; unread?: boolean; className?: string }) {
  return (
    <button
      type="button"
      data-jump
      data-unread={unread || undefined}
      onClick={onClick}
      className={cn(
        "flex h-8 animate-result-in cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium whitespace-nowrap shadow-[0_12px_28px_-12px_rgb(0_0_0/0.9)] ring-1 ring-inset outline-none backdrop-blur-xl transition-colors focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] motion-reduce:animate-none",
        unread ? "bg-primary-from text-primary-foreground ring-white/15 hover:bg-primary-hover-from" : "bg-popover/95 text-foreground/90 ring-border hover:bg-accent",
        className,
      )}
    >
      {unread && <span className="size-1.5 rounded-full bg-white" aria-hidden="true" />}
      <ArrowDown className="size-3.5" aria-hidden="true" /> {label}
    </button>
  );
}
