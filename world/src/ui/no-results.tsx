import { RotateCcw, SearchX, type LucideIcon } from "lucide-react";

import { useUi, type Noun } from "./i18n";
import { cn } from "./utils";
import { Button } from "./button";
import { Text } from "./typography";

export function NoResults({ noun, onClear, icon: Icon = SearchX, compact = false, className }: { noun: Noun; onClear: () => void; icon?: LucideIcon; compact?: boolean; className?: string }) {
  const t = useUi();
  return (
    <div role="status" className={cn("flex flex-col items-center text-center", compact ? "gap-2 px-4 py-10" : "gap-3 px-6 py-20", className)}>
      <Icon className={cn("text-muted-foreground", compact ? "size-6" : "size-8")} aria-hidden="true" />
      <Text variant="h3" className={cn("text-balance", compact && "text-[14px]")}>{t.noResults.searched(noun)}</Text>
      <Button variant="secondary" size="sm" onClick={onClear} className="mt-1">
        <RotateCcw /> {t.noResults.clearSearch}
      </Button>
    </div>
  );
}
