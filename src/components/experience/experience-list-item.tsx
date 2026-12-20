import { memo, useState } from "react";
import { AudioLines, FileText, Loader2, RotateCcw } from "lucide-react";

import type { Experience, ExperienceProgress } from "@/lib/api";
import { durationLabel, experienceShortDate, experienceTime, progressPercent, speakerName, speakerTone, wordsLabel } from "@/lib/experiences";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const ExperienceListItem = memo(function ExperienceListItem({
  experience: e,
  progress,
  active,
  onSelect,
  onRetry,
}: {
  experience: Experience;
  progress: ExperienceProgress | undefined;
  active: boolean;
  onSelect: (id: string) => void;
  onRetry?: (id: string) => Promise<void>;
}) {
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const percent = progressPercent(progress, e);
  const processing = e.status === "queued" || e.status === "processing";
  const time = experienceTime(e.startTime);
  const people = e.speakers.filter((s) => s.segments > 0);
  const failed = e.status === "failed";
  async function retry() {
    if (!onRetry) return;
    setRetrying(true);
    setRetryFailed(false);
    try {
      await onRetry(e.id);
    } catch {
      setRetryFailed(true);
    } finally {
      setRetrying(false);
    }
  }
  return (
    <div className="relative">
    <button
      type="button"
      onClick={() => onSelect(e.id)}
      aria-current={active ? "true" : undefined}
      className={cn("relative flex w-full cursor-pointer flex-col gap-1.5 rounded-xl px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-accent" : "hover:bg-accent/50")}
    >
      {active && <span className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[14px] font-medium text-foreground">{experienceShortDate(e.occurredOn)}</span>
          {time && <span className="text-[12px] text-muted-foreground tabular-nums">{time}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-muted-foreground tabular-nums">
          {e.source === "audio" ? <AudioLines className="size-3" /> : <FileText className="size-3" />}
          {durationLabel(e.durationMs) ?? (e.wordCount > 0 ? wordsLabel(e.wordCount) : null)}
        </span>
      </span>
      {processing ? (
        <span className="space-y-1">
          <span className="flex items-center gap-1.5 text-[12px] text-brand-cyan">
            <Loader2 className="size-3 animate-spin" />
            {e.status === "queued" && !progress ? t.experiences.list.queued : percent !== null ? t.experiences.list.processingPercent(t.experiences.percent(Math.floor(percent))) : t.experiences.list.processing}
          </span>
          <span className="block h-1 overflow-hidden rounded-full bg-foreground/[0.07]">
            <span className="block h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-500" style={{ width: `${Math.max(3, percent ?? 3)}%` }} />
          </span>
        </span>
      ) : failed ? (
        <span className={cn("text-[12px] text-destructive", onRetry && "pr-28")}>{retryFailed ? t.experiences.list.retryFailed : t.experiences.list.failed}</span>
      ) : (
        <>
          {people.length > 0 && (
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {people.slice(0, 4).map((s) => (
                <span key={s.key} className="inline-flex min-w-0 items-center gap-1 text-[12px] text-foreground/80">
                  <span className={cn("size-1.5 shrink-0 rounded-full", speakerTone(e.speakers, s.key).dot)} />
                  <span className="max-w-[160px] truncate">{speakerName(s)}</span>
                </span>
              ))}
              {people.length > 4 && <span className="text-[11.5px] text-muted-foreground">+{people.length - 4}</span>}
            </span>
          )}
          {e.preview && <span className={cn("line-clamp-2 text-[12.5px] leading-5 break-words", active ? "text-foreground/75" : "text-muted-foreground")}>{e.preview}</span>}
        </>
      )}
    </button>
    {failed && onRetry && (
      <Button variant="outline" size="sm" onClick={() => void retry()} disabled={retrying} className="absolute right-3 bottom-2.5 h-7 gap-1 px-2 text-[12px]">
        {retrying ? <Loader2 className="animate-spin" /> : <RotateCcw />} {t.common.retry}
      </Button>
    )}
    </div>
  );
});
