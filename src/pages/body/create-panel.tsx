import { useEffect, useState } from "react";
import { Loader2, Wand2 } from "lucide-react";

import type { BodyJobProgress } from "@/lib/api";
import { cancelBodyCreation, clearBodyError, startBodyCreation, useCloneJobs } from "@/lib/clone-jobs";
import { formatClock, formatPercent } from "@/lib/format";
import { t } from "@/i18n";
import { ConsentCheck } from "@/components/clone/consent-check";
import { errorMessage } from "@/components/clone/errors";
import { PhotoGuide } from "@/components/face-photo-checks";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";
import { PhotoSlot } from "./photo-slot";
import { ErrorValue, LoadError } from "@/components/ui/load-error";
import { Bar, Delayed, ValueSkeleton } from "@/components/ui/skeleton";

export interface Measures {
  height: string;
  weight: string;
}

export function parseMeasures(m: Measures): { height: number | null; weight: number | null; heightOk: boolean; weightOk: boolean } {
  const read = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  const height = read(m.height);
  const weight = read(m.weight);
  const heightOk = height !== null && Number.isFinite(height) && height >= 50 && height <= 260;
  const weightOk = weight === null || (Number.isFinite(weight) && weight >= 2 && weight <= 400);
  return { height, weight, heightOk, weightOk };
}

function stageLabel(stage: string): string {
  return (t.body.stages as Record<string, string>)[stage] ?? t.body.stageFallback;
}

function CreationProgress({ job, startedAt, cancelling, cancelError, onCancel }: { job: BodyJobProgress | null; startedAt: number; cancelling: boolean; cancelError: string | null; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);
  const percent = Math.round((job?.progress ?? 0) * 100);
  return (
    <div className="space-y-4 rounded-2xl bg-background/40 p-6 ring-1 ring-inset ring-border/70" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Text variant="body" className="flex min-w-0 items-center gap-2 font-medium text-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin text-brand-cyan" /> {job ? stageLabel(job.stage) : t.body.stages.start}
        </Text>
        <div className="ml-auto flex items-center gap-3">
          <span className="font-mono text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
            {formatPercent(percent)} · {formatClock(Math.max(0, now - startedAt))}
          </span>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={cancelling}>
            {cancelling && <Loader2 className="animate-spin" />}
            {t.body.section.cancelJob}
          </Button>
        </div>
      </div>
      <InlineError message={cancelError} className="justify-end text-right" />
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
        <div className="h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-500" style={{ width: `${Math.max(3, percent)}%` }} />
      </div>
      <Text variant="caption">{t.body.section.firstRunHint}</Text>
    </div>
  );
}

function MeasureField({
  id,
  label,
  unit,
  hint,
  value,
  invalid,
  error,
  required,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  hint: string;
  value: string;
  invalid: boolean;
  error: string;
  required?: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="flex items-baseline gap-1 text-[12.5px] font-medium text-foreground/90">
        {label}
        {required && <span className="text-brand-lavender">*</span>}
      </label>
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-hint`}
          disabled={disabled}
          className="pr-11 tabular-nums"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[12.5px] text-muted-foreground">{unit}</span>
      </div>
      <p id={`${id}-hint`} className={invalid ? "text-[12px] leading-4 text-destructive" : "text-[12px] leading-4 text-muted-foreground"}>
        {invalid ? error : hint}
      </p>
    </div>
  );
}

export function CreatePanel({
  ready,
  photos,
  saving,
  measures,
  onMeasures,
  onPhoto,
  onRemovePhoto,
  photosState = "ready",
  photosError = null,
  onRetryPhotos,
}: {
  photosState?: "loading" | "error" | "ready";
  photosError?: string | null;
  onRetryPhotos?: () => void;
  ready: boolean;
  photos: (string | null)[];
  saving: Set<number>;
  measures: Measures;
  onMeasures: (next: Measures) => void;
  onPhoto: (slot: number, file: File) => void;
  onRemovePhoto: (slot: number) => void;
}) {
  const jobs = useCloneJobs();
  const job = jobs.body;
  const [consent, setConsent] = useState(false);
  const error = jobs.bodyError ? errorMessage(jobs.bodyError) : null;
  const filled = photos.filter(Boolean).length;
  const parsed = parseMeasures(measures);
  const heightTouched = measures.height.trim() !== "";
  const blocker = !ready ? t.body.section.installFirst : filled < 8 ? t.body.section.needPhotos(8 - filled) : !parsed.heightOk ? t.body.section.needHeight : null;
  const canCreate = ready && filled === 8 && parsed.heightOk && parsed.weightOk && saving.size === 0;
  const g = t.body.guide;

  if (job) return <CreationProgress job={job.progress} startedAt={job.startedAt} cancelling={job.cancelling} cancelError={job.cancelError} onCancel={cancelBodyCreation} />;

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-2xl bg-brand-violet/[0.05] p-5 ring-1 ring-inset ring-brand-violet/25">
        <Text variant="label">{g.title}</Text>
        <PhotoGuide
          items={[
            { ok: true, text: g.pose },
            { ok: true, text: g.turn },
            { ok: true, text: g.framing },
            { ok: true, text: g.clothes },
            { ok: false, text: g.loose },
            { ok: false, text: g.cut },
            { ok: false, text: g.others },
          ]}
        />
      </div>

      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <Text as="h3" variant="h3">
              {t.body.photos.title}
            </Text>
            <Text variant="small">{t.body.photos.description}</Text>
          </div>
          <span className="shrink-0 font-mono text-[12px] text-muted-foreground tabular-nums">{photosState === "ready" ? t.body.photos.count(filled) : photosState === "error" ? <ErrorValue /> : <ValueSkeleton className="w-16" />}</span>
        </div>
        {photosState === "error" ? (
          <LoadError title={t.body.photos.loadFailed} detail={photosError} onRetry={onRetryPhotos} className="rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70" />
        ) : photosState === "loading" ? (
          <Delayed>
            <div role="status" aria-label={t.common.loading} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {photos.map((_, slot) => (
                <Bar key={slot} className="aspect-[3/4] w-full rounded-2xl" />
              ))}
            </div>
          </Delayed>
        ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((url, slot) => (
            <PhotoSlot
              key={slot}
              slot={slot}
              url={url}
              saving={saving.has(slot)}
              disabled={false}
              onFile={(file) => onPhoto(slot, file)}
              onRemove={() => onRemovePhoto(slot)}
            />
          ))}
        </div>
        )}
      </div>

      <div className="space-y-3">
        <Text as="h3" variant="h3">
          {t.body.measures.title}
        </Text>
        <div className="grid gap-4 sm:grid-cols-2 lg:max-w-xl">
          <MeasureField
            id="body-height"
            label={t.body.measures.height}
            unit={t.body.measures.cm}
            hint={t.body.measures.heightHint}
            value={measures.height}
            invalid={heightTouched && !parsed.heightOk}
            error={t.body.measures.heightInvalid}
            required
            disabled={false}
            onChange={(height) => onMeasures({ ...measures, height })}
          />
          <MeasureField
            id="body-weight"
            label={t.body.measures.weight}
            unit={t.body.measures.kg}
            hint={t.body.measures.weightHint}
            value={measures.weight}
            invalid={!parsed.weightOk}
            error={t.body.measures.weightInvalid}
            disabled={false}
            onChange={(weight) => onMeasures({ ...measures, weight })}
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70 md:flex-row md:items-center md:justify-between">
        <ConsentCheck checked={consent} onChange={setConsent}>
          {t.body.section.consent}
        </ConsentCheck>
        <Button
          onClick={() => parsed.height !== null && void startBodyCreation(parsed.height, parsed.weight)}
          disabled={!consent || !canCreate}
          className="shrink-0"
        >
          <Wand2 /> {t.body.section.create}
        </Button>
      </div>
      {blocker && <Text variant="caption">{blocker}</Text>}
      {error && (
        <Alert tone="destructive" onDismiss={clearBodyError}>
          <span className="whitespace-pre-line">{error}</span>
        </Alert>
      )}
    </div>
  );
}
