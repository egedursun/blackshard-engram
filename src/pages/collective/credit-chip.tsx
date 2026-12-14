import { Coins } from "lucide-react";

import { locale, t } from "@/i18n";
import { formatCredits } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONES = {
  brand: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/30",
  need: "bg-brand-pink/12 text-brand-pink ring-brand-pink/35",
  gain: "bg-success/12 text-success ring-success/30",
  plain: "bg-accent/70 text-foreground ring-border/70",
};

export function CreditChip({ micro, tone = "brand", size = "sm", className }: { micro: number; tone?: keyof typeof TONES; size?: "sm" | "lg"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-md align-baseline font-semibold whitespace-nowrap tabular-nums ring-1 ring-inset",
        size === "lg" ? "px-2.5 py-1.5 text-[15px] leading-none" : "px-1.5 py-[3px] text-[12.5px] leading-none",
        TONES[tone],
        className,
      )}
    >
      <Coins className={cn("mr-1 inline-block", size === "lg" ? "size-4 align-[-0.17em]" : "size-3 align-[-0.1em]")} aria-hidden="true" />
      {t.collective.credits(formatCredits(micro))}
    </span>
  );
}

export function Emphasis({ children }: { children: string }) {
  return <span className="font-semibold text-foreground tabular-nums">{children}</span>;
}

export function Price({ cents, currency, className }: { cents: number; currency: string; className?: string }) {
  const parts = new Intl.NumberFormat(locale(), { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).formatToParts(cents / 100);
  const small = "inline-block -translate-y-[0.95em] text-[0.42em] font-semibold";
  return (
    <span className={cn("inline-block leading-none font-semibold tracking-tight whitespace-nowrap tabular-nums", className)}>
      {parts.map((part, i) =>
        part.type === "currency" ? (
          <span key={i} className={cn(small, "mr-0.5 text-muted-foreground")}>
            {part.value}
          </span>
        ) : part.type === "decimal" || part.type === "fraction" ? (
          <span key={i} className={small}>
            {part.value}
          </span>
        ) : part.type === "literal" ? null : (
          <span key={i}>{part.value}</span>
        ),
      )}
    </span>
  );
}

export function formatUsd(cents: number, currency = "USD", fraction?: number): string {
  const digits = fraction ?? (cents % 100 === 0 ? 0 : 2);
  return new Intl.NumberFormat(locale(), { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2) }).format(cents / 100);
}
