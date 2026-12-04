import { t } from "@/i18n";
import { formatInteger, formatTotalDuration } from "@/lib/format";
import { TOTAL_QUESTIONS } from "@/lib/questions";
import { useCountUp } from "@/lib/use-count-up";
import { cn } from "@/lib/utils";
import { Text, textVariants } from "@/components/ui/typography";

import type { Totals } from "./use-overview-stats";

function Stat({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <div className="min-w-0 space-y-2 border-l border-border pl-5">
      <dt className={cn(textVariants({ variant: "label" }), "truncate")}>{label}</dt>
      <dd className="truncate text-[24px] leading-none font-semibold tracking-tight tabular-nums text-foreground" title={value}>
        {value}
      </dd>
      {caption && <dd className={cn(textVariants({ variant: "caption" }), "truncate")}>{caption}</dd>}
    </div>
  );
}

interface Props {
  totals: Totals;
  memoryCount: number;
  writingCount: number;
  writingCategories: number;
  photoCount: number;
  photoMemories: number;
  voiceState: "model" | "sample" | "ready";
  voiceClips: number;
}

export function OverviewHero({ totals, memoryCount, writingCount, writingCategories, photoCount, photoMemories, voiceState, voiceClips }: Props) {
  const shown = useCountUp(totals.answered);
  const completion = TOTAL_QUESTIONS === 0 ? 0 : Math.min(100, (totals.answered / TOTAL_QUESTIONS) * 100);
  const s = t.overview.stats;

  return (
    <div className="grid gap-10 border-t border-border pt-10 lg:grid-cols-[minmax(0,auto)_1fr] lg:items-end">
      <div className="space-y-5">
        <div className="flex items-baseline gap-3">
          <span className="text-[96px] leading-none font-semibold tracking-[-0.035em] tabular-nums text-foreground">{formatInteger(shown)}</span>
          <span className="font-mono text-[15px] text-muted-foreground tabular-nums">/ {formatInteger(TOTAL_QUESTIONS)}</span>
        </div>
        <div className="space-y-2.5">
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.07]"
            role="progressbar"
            aria-label={t.overview.recorded}
            aria-valuemin={0}
            aria-valuemax={TOTAL_QUESTIONS}
            aria-valuenow={totals.answered}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-700 ease-out"
              style={{ width: `${completion}%` }}
            />
          </div>
          <Text variant="small">{t.overview.recorded}</Text>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-10 gap-y-7 sm:grid-cols-3">
        <Stat label={s.audio} value={formatTotalDuration(totals.audioMs)} />
        <Stat label={s.words} value={formatInteger(totals.words)} caption={totals.writingWords > 0 ? s.wordsInWritings(totals.writingWords) : undefined} />
        <Stat label={s.memories} value={formatInteger(memoryCount)} caption={totals.oldestMemory ? s.oldest(totals.oldestMemory.slice(0, 4)) : s.none} />
        <Stat label={s.writings} value={formatInteger(writingCount)} caption={writingCount === 0 ? s.none : s.categories(writingCategories)} />
        <Stat
          label={s.photos}
          value={formatInteger(photoCount)}
          caption={photoCount === 0 ? s.none : photoMemories > 0 ? s.photoMemories(photoMemories) : undefined}
        />
        <Stat
          label={s.voice}
          value={voiceState === "ready" ? s.ready : s.missing}
          caption={voiceState === "ready" ? s.clips(voiceClips) : voiceState === "model" ? s.noModel : s.noSample}
        />
      </dl>
    </div>
  );
}
