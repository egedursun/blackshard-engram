import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TONE_STYLE, type SearchView } from "@/lib/search-view";

export function MemoryIndexProgress({ view, className }: { view: SearchView; className?: string }) {
  const tone = TONE_STYLE[view.tone];
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="min-w-0 truncate font-medium text-foreground/90">{view.title}</span>
        {view.percent !== null && <span className="shrink-0 tabular-nums text-muted-foreground">{formatPercent(view.percent)}</span>}
      </div>
      <div
        role="progressbar"
        aria-label={view.title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={view.percent ?? undefined}
        className="relative h-1.5 overflow-hidden rounded-full bg-muted"
      >
        {view.percent === null ? (
          <div className={cn("absolute inset-y-0 w-1/3 animate-[indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-gradient-to-r", tone.bar)} />
        ) : (
          <div className={cn("h-full rounded-full bg-gradient-to-r transition-[width] duration-300 ease-out", tone.bar)} style={{ width: `${Math.max(view.percent, 2)}%` }} />
        )}
      </div>
      {view.detail && <p className="text-[11.5px] tabular-nums text-muted-foreground">{view.detail}</p>}
    </div>
  );
}
