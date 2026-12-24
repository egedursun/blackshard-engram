import { type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "./utils";

export function ShowMoreButton({ expanded, onClick, className, children, ...rest }: { expanded: boolean; onClick: () => void; className?: string; children: ReactNode } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <button {...rest} type="button" aria-expanded={expanded} onClick={onClick} className={cn("hit-44 flex cursor-pointer items-center gap-1.5 rounded-md py-1 text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", className)}>
      {children}
      <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
    </button>
  );
}
