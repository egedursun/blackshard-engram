import type { ReactNode } from "react";
import { ArrowLeft, CheckCircle2, TriangleAlert, type LucideIcon } from "lucide-react";

import { locale } from "@/i18n";
import { cn } from "@/lib/utils";

const TONES = ["from-brand-violet/30 to-brand-cyan/20 text-brand-lavender", "from-brand-cyan/25 to-success/15 text-brand-cyan", "from-brand-pink/25 to-brand-violet/20 text-brand-pink", "from-warning/25 to-brand-pink/15 text-warning"];

export function Monogram({ label, seed, className }: { label: string; seed: string; className?: string }) {
  const tone = TONES[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
  const letters = label
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase(locale()))
    .join("");
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-[12.5px] font-semibold ring-1 ring-inset ring-white/10", tone, className)} aria-hidden="true">
      {letters || "?"}
    </span>
  );
}

export function ErrorNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("whitespace-pre-line rounded-lg bg-destructive/[0.06] px-3 py-2 text-[12.5px] leading-5 text-destructive ring-1 ring-inset ring-destructive/25 [overflow-wrap:anywhere]", className)} role="alert">
      {children}
    </p>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-success/[0.07] px-3 py-2 text-[12.5px] leading-5 text-success ring-1 ring-inset ring-success/25" role="status">
      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" /> <span className="min-w-0">{children}</span>
    </p>
  );
}

export function WarningNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-warning/[0.07] px-3 py-2 text-[12.5px] leading-5 text-warning ring-1 ring-inset ring-warning/25" role="status">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> <span className="min-w-0">{children}</span>
    </p>
  );
}

export function EmptyHint({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/80 px-4 py-6 text-center">
      <span className="grid size-10 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Icon className="size-[18px]" />
      </span>
      <p className="text-[13.5px] font-medium text-foreground">{title}</p>
      <p className="max-w-sm text-[12.5px] leading-5 text-muted-foreground">{body}</p>
    </div>
  );
}

export function BackButton({ onClick, disabled, label }: { onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
    >
      <ArrowLeft className="size-4" />
    </button>
  );
}
