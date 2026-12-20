import { RotateCcw, SearchX, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export interface Noun {
  one: string;
  other: string;
}

export function NoResults({ noun, total, filtered, onClear, icon: Icon = SearchX, compact = false, className }: { noun: Noun; total?: number; filtered: boolean; onClear: () => void; icon?: LucideIcon; compact?: boolean; className?: string }) {
  const U = t.ui.noResults;
  return (
    <div role="status" className={cn("flex flex-col items-center text-center", compact ? "gap-2 px-4 py-10" : "gap-3 px-6 py-20", className)}>
      <Icon className={cn("text-muted-foreground", compact ? "size-6" : "size-8")} aria-hidden="true" />
      <Text variant="h3" className={cn("text-balance", compact && "text-[14px]")}>{filtered ? U.filtered(noun) : U.searched(noun)}</Text>
      {total !== undefined && total > 0 && <Text variant="small" className={cn("max-w-md", compact && "text-[12.5px]")}>{U.total(total, noun)}</Text>}
      <Button variant="secondary" size="sm" onClick={onClear} className="mt-1">
        <RotateCcw /> {filtered ? t.common.clearFilters : U.clearSearch}
      </Button>
    </div>
  );
}
