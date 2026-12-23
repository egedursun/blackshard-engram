import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";

function pageItems(current: number, total: number): (number | "gap")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: (number | "gap")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push("gap");
  for (let p = start; p <= end; p++) items.push(p);
  if (end < total - 1) items.push("gap");
  items.push(total);
  return items;
}

export function Pagination({
  page,
  pageCount,
  onPageChange,
  className,
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  className?: string;
}) {
  if (pageCount <= 1) return null;
  const btn =
    "grid h-9 min-w-9 cursor-pointer place-items-center rounded-lg px-2 text-[13px] tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <nav data-pagination aria-label={t.ui.pagination.label} className={cn("flex items-center justify-center gap-1", className)}>
      <button
        type="button"
        className={cn(btn, "text-muted-foreground hover:bg-accent hover:text-foreground")}
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        aria-label={t.ui.pagination.previous}
      >
        <ChevronLeft className="size-4" />
      </button>
      {pageItems(page, pageCount).map((item, i) =>
        item === "gap" ? (
          <span key={`gap-${i}`} className="px-1 text-muted-foreground" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            onClick={() => onPageChange(item)}
            aria-current={item === page ? "page" : undefined}
            className={cn(
              btn,
              item === page
                ? "bg-accent font-medium text-foreground ring-1 ring-inset ring-border"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            {item}
          </button>
        ),
      )}
      <button
        type="button"
        className={cn(btn, "text-muted-foreground hover:bg-accent hover:text-foreground")}
        onClick={() => onPageChange(page + 1)}
        disabled={page >= pageCount}
        aria-label={t.ui.pagination.next}
      >
        <ChevronRight className="size-4" />
      </button>
    </nav>
  );
}

export function usePaged<T>(items: T[], size: number) {
  const [wanted, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(wanted, pageCount);
  return { visible: items.slice((page - 1) * size, page * size), page, pageCount, setPage };
}
