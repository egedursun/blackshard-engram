import { Building2 } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export function InternalBalanceNote({ layout = "block", className }: { layout?: "block" | "compact"; className?: string }) {
  if (layout === "compact") {
    return (
      <p data-internal-balance-note="" className={cn("flex items-start gap-2 text-[12.5px] leading-5 text-foreground/80", className)}>
        <Building2 className="mt-[3px] size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
        <span className="min-w-0">{t.collective.internalNote}</span>
      </p>
    );
  }
  return (
    <div data-internal-balance-note="" className={cn("flex items-start gap-3 rounded-xl bg-brand-cyan/[0.05] px-4 py-3 ring-1 ring-inset ring-brand-cyan/20", className)}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-cyan/12 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
        <Building2 className="size-4" aria-hidden="true" />
      </span>
      <p className="min-w-0 self-center text-[13px] leading-6 text-foreground/85">{t.collective.internalNote}</p>
    </div>
  );
}
