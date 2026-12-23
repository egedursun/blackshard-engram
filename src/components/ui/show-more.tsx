import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

export function ShowMoreButton({ expanded, onClick, className, children }: { expanded: boolean; onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={expanded} onClick={onClick} className={cn("hit-44 flex cursor-pointer items-center gap-1.5 rounded-md py-1 text-[12px] font-medium text-brand-lavender outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", className)}>
      {children}
      <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
    </button>
  );
}

export function useShowMore<T>(items: T[], step: number) {
  const [count, setCount] = useState(step);
  const shown = Math.max(step, Math.min(count, items.length));
  const left = Math.max(0, items.length - shown);
  return {
    visible: items.slice(0, shown),
    left,
    next: Math.min(left, step),
    folds: items.length > step,
    more: () => setCount(shown + step),
    less: () => setCount(step),
  };
}

export function ShowMore({ paged, more, less, className }: { paged: ReturnType<typeof useShowMore>; more: (n: number) => string; less: string; className?: string }) {
  if (!paged.folds) return null;
  const done = paged.left === 0;
  return (
    <div className={cn("flex justify-center", className)}>
      <ShowMoreButton expanded={done} onClick={done ? paged.less : paged.more}>
        {done ? less : more(paged.next)}
      </ShowMoreButton>
    </div>
  );
}
