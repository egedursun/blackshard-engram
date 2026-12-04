import type { ReactNode } from "react";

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
    <label className={cn("flex items-start gap-3", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--brand-violet)] disabled:cursor-not-allowed"
      />
      <span className="text-[13px] leading-5 text-foreground/90">{children}</span>
    </label>
  );
}
