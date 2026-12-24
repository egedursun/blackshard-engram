import { type ReactNode } from "react";
import { type LucideIcon } from "lucide-react";

import { cn } from "./utils";

export function EmptyState({ icon: Icon, title, body, action, compact = false, className, ...rest }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode; compact?: boolean; className?: string } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <div data-empty {...rest} role="status" className={cn("flex flex-1 flex-col items-center justify-center text-center", compact ? "gap-1.5 px-4 py-8" : "gap-2 px-8 py-16", className)}>
      <span className={cn("grid place-items-center bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25", compact ? "size-9 rounded-xl" : "size-11 rounded-2xl")}>
        <Icon className={compact ? "size-4" : "size-5"} aria-hidden="true" />
      </span>
      <p className={cn("mt-1 font-medium text-balance text-foreground/90", compact ? "text-[13px]" : "text-[14px]")}>{title}</p>
      {body && <p className={cn("max-w-sm text-pretty text-muted-foreground", compact ? "text-[12px] leading-[18px]" : "text-[12.5px] leading-5")}>{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
