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

export function formatUsd(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat(locale(), { style: "currency", currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 3 }).format(cents / 100);
}
