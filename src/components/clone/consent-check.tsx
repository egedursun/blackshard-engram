import type { ReactNode } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export function ConsentCheck({
  checked,
  onChange,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "group -mx-2 flex items-start gap-3 rounded-xl px-2 py-2 transition-colors",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-accent/40",
      )}
    >
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={cn(
          "mt-px grid size-5 shrink-0 place-items-center rounded-md ring-1 ring-inset transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
          checked ? "bg-brand-violet text-white ring-brand-violet" : "bg-background/60 ring-border group-hover:ring-brand-violet/60",
        )}
      >
        {checked && <Check className="size-3.5" strokeWidth={3} />}
      </span>
      <span className="text-[13px] leading-5 text-foreground/90">{children}</span>
    </label>
  );
}
