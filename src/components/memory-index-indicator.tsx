import { AlertTriangle, DatabaseZap } from "lucide-react";

import { t } from "@/i18n";
import { describePhotos, describeSearch, TONE_STYLE, useDelayedFlag } from "@/lib/search-view";
import { useSearchStatus } from "@/lib/use-search-status";
import { cn } from "@/lib/utils";
import { MemoryIndexProgress } from "@/components/memory-index-progress";

const RADIUS = 17;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function MemoryIndexIndicator({ onOpen, disabled }: { onOpen: () => void; disabled?: boolean }) {
  const { status, loadError } = useSearchStatus();
  const view = describeSearch(status);
  const ready = status?.phase === "ready";
  const longSync = useDelayedFlag(Boolean(ready && status?.syncing), 600);
  const photos = describePhotos(status);
  const failed = view.tone === "error" || loadError !== null;
  const visible = failed || Boolean(status?.rebuiltAt) || (status !== null && !ready && status.phase !== "unsupported" && status.phase !== "idle") || longSync || Boolean(photos?.active);
  if (!visible) return null;

  const tone = TONE_STYLE[view.tone];
  const offset = view.percent === null ? CIRCUMFERENCE * 0.72 : CIRCUMFERENCE * (1 - view.percent / 100);

  return (
    <div className="group relative md:mt-4 md:-mb-0.5">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        aria-label={t.overview.memoryIndex.indicatorLabel(view.detail ? `${view.title}: ${view.detail}` : view.title)}
        className="relative grid size-11 cursor-pointer place-items-center rounded-xl outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
      >
        <svg viewBox="0 0 40 40" className={cn("absolute size-10 -rotate-90", view.percent === null && !failed && "animate-spin [animation-duration:1.6s]")} aria-hidden="true">
          <circle cx="20" cy="20" r={RADIUS} fill="none" strokeWidth="2.5" className="stroke-muted" />
          {!failed && (
            <circle
              cx="20"
              cy="20"
              r={RADIUS}
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              stroke="url(#memory-index-ring)"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={offset}
              className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
          )}
          <defs>
            <linearGradient id="memory-index-ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--brand-violet)" />
              <stop offset="55%" stopColor="var(--brand-cyan)" />
              <stop offset="100%" stopColor="var(--brand-pink)" />
            </linearGradient>
          </defs>
        </svg>
        {failed ? <AlertTriangle className="size-[17px] text-destructive" aria-hidden="true" /> : <DatabaseZap className="size-[17px] text-foreground/85" aria-hidden="true" />}
        {failed && <span className={cn("absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-card", tone.dot)} />}
      </button>
      <div
        role="status"
        className="pointer-events-none invisible absolute bottom-0 left-full z-50 ml-3 w-64 translate-x-1 rounded-xl bg-popover p-3.5 opacity-0 shadow-2xl shadow-black/40 ring-1 ring-border/80 transition-all duration-150 group-focus-within:visible group-focus-within:translate-x-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-x-0 group-hover:opacity-100"
      >
        <p className="mb-2.5 text-[11.5px] font-medium text-muted-foreground">{t.overview.memoryIndex.title}</p>
        {failed ? (
          <div className="space-y-1.5">
            <p className="text-[12.5px] font-medium text-destructive">{loadError ? t.overview.memoryIndex.statusUnavailable : view.title}</p>
            <p className="line-clamp-3 text-[11.5px] text-muted-foreground">{t.overview.memoryIndex.indicatorFailed}</p>
          </div>
        ) : (
          <MemoryIndexProgress view={view} />
        )}
        {status?.rebuiltAt && <p className="mt-2 text-[11.5px] leading-4 text-warning">{t.overview.memoryIndex.rebuiltShort}</p>}
      </div>
    </div>
  );
}
