import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, BadgeCheck, Feather, Gem, Ghost, PauseCircle } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { formatDateTime, formatInteger, formatPercent } from "@/lib/format";
import { engravePercent, stylePercent, useEngrave } from "@/lib/use-engrave";
import type { StyleProgress } from "@/lib/api";
import { PROVIDER_LABEL } from "@/lib/use-connections";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { LoadError, LoadNotice } from "@/components/ui/load-error";
import { Tip } from "@/components/ui/tip";

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <div className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
      <dt className="text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className={cn("text-[17px] leading-6 font-semibold tabular-nums", tone === "warning" ? "text-warning" : "text-foreground")}>{value}</dd>
    </div>
  );
}

function StyleRow({ style, running, error }: { style: StyleProgress; running: boolean; error: string | null }) {
  const L = t.overview.engrave;
  const parts = style.needed < style.total ? [L.styleSample(formatInteger(style.labelled), formatInteger(style.needed)), L.styleSampleOf(formatInteger(style.total))] : [L.styleProgress(formatInteger(style.labelled), formatInteger(style.total))];
  const label = parts.join(", ");
  return (
    <div data-testid="engrave-style" className="space-y-2 rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px]">
        <Feather className={cn("size-3.5 shrink-0", running ? "text-brand-cyan" : "text-brand-lavender")} aria-hidden="true" />
        <span className="font-medium text-foreground/90">{L.style}</span>
        {parts.map((part) => (
          <span key={part} className="text-muted-foreground tabular-nums">
            {part}
          </span>
        ))}
        {style.skipped > 0 && (
          <Tip content={L.styleSkippedHint} align="start">
            <span tabIndex={0} aria-label={`${L.styleSkipped(formatInteger(style.skipped))}. ${L.styleSkippedHint}`} className="rounded-sm text-warning/90 tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {L.styleSkipped(formatInteger(style.skipped))}
            </span>
          </Tip>
        )}
      </div>
      <Progress value={stylePercent(style)} aria-label={`${L.style}: ${label}`} className="h-1" />
      {error && <Text variant="caption" className="text-warning [overflow-wrap:anywhere]">{t.chat.engrave.styleFailed(error)}</Text>}
    </div>
  );
}

export function EngraveOverviewCard({ onOpen }: { onOpen: () => void }) {
  const L = t.overview.engrave;
  const { status, loadError, refresh } = useEngrave();
  const phase = status?.phase ?? null;
  const stale = phase === "done" && Boolean(status?.stale);
  const description = !status ? "" : phase === "running" ? L.running : phase === "paused" ? L.paused : phase === "done" ? (stale ? (status.taggingReady ? L.stale : L.staleNeedsModel) : L.done) : status.taggingReady ? L.idle : L.idleNeedsModel;
  const percent = status ? engravePercent(status) : 0;
  const card = status?.card ?? null;
  const [specterCount, setSpecterCount] = useState<number | null>(null);
  const missing = status?.missingCards.length ?? 0;
  useEffect(() => {
    let cancelled = false;
    api.spectersGet().then(
      (book) => !cancelled && setSpecterCount(book.specters.filter((s) => s.kind !== "legacy").length),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [missing]);

  return (
    <Section
      title={L.title}
      description={description}
      actions={
        <button type="button" onClick={onOpen} className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {t.common.open} <ArrowRight className="size-3.5" />
        </button>
      }
    >
      {loadError && (status ? <LoadNotice title={t.ui.loadError.section} detail={loadError} onRetry={() => void refresh()} className="mb-3" /> : <LoadError compact title={t.ui.loadError.section} detail={loadError} onRetry={() => void refresh()} />)}
      {status && (
        <div className="space-y-4">
          {(phase === "running" || phase === "paused") && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[13px]">
                {phase === "paused" ? <PauseCircle className="size-4 text-warning" aria-hidden="true" /> : <Gem className="size-4 text-brand-violet" aria-hidden="true" />}
                <span className="tabular-nums text-foreground/90">{L.progress(formatInteger(status.done), formatInteger(status.total), formatPercent(percent))}</span>
              </div>
              <Progress value={percent} aria-label={L.progress(formatInteger(status.done), formatInteger(status.total), formatPercent(percent))} />
              {phase === "paused" && status.error && <Text variant="caption" className="[overflow-wrap:anywhere]">{status.error}</Text>}
            </div>
          )}
          {card && (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                <span className="flex items-center gap-2">
                  {stale ? <AlertTriangle className="size-4 text-warning" aria-hidden="true" /> : <BadgeCheck className="size-4 text-success" aria-hidden="true" />}
                  <span className="text-foreground/90">{L.last(formatDateTime(card.createdAt))}</span>
                </span>
                <span className="text-muted-foreground">{L.model(card.provider in PROVIDER_LABEL ? `${PROVIDER_LABEL[card.provider as keyof typeof PROVIDER_LABEL]} · ${card.model}` : card.model)}</span>
              </div>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label={L.sections} value={formatInteger(card.sections)} />
                <Stat label={L.filled} value={`${formatInteger(card.filled)}/${formatInteger(card.fields)}`} />
                <Stat label={L.records} value={formatInteger(card.records)} />
                <Stat label={L.changes} value={phase === "done" ? formatInteger(status.pending) : "—"} tone={stale ? "warning" : undefined} />
              </dl>
              {phase === "done" && status.threshold > 0 && <Text variant="caption">{L.threshold(formatInteger(status.threshold))}</Text>}
              {specterCount !== null && specterCount > 0 && (
                <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                  <Ghost className={cn("size-4", missing > 0 ? "text-warning" : "text-brand-lavender")} aria-hidden="true" />
                  {L.specterCards(formatInteger(specterCount - missing), formatInteger(specterCount))}
                </p>
              )}
            </>
          )}
          {status.style && status.style.total > 0 && <StyleRow style={status.style} running={Boolean(status.styling)} error={status.styleError ?? null} />}
        </div>
      )}
    </Section>
  );
}
