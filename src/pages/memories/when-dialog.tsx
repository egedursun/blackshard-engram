import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertCircle, CalendarRange, Loader2 } from "lucide-react";

import { locale, t } from "@/i18n";
import type { MemoryPrecision } from "@/lib/api";
import {
  MAX_AGE,
  PRECISIONS,
  SEASONS,
  ageAt,
  encodeWhen,
  monthNames,
  parseWhen,
  partsFor,
  resolveWhen,
  spanContext,
  spanText,
  whenLabel,
  type Season,
  type WhenParts,
} from "@/lib/memory-when";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";

import { lifeYear, parseDay } from "./dates";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  birthDate: string;
  today: string;
  onSubmit: (spec: string) => Promise<void> | void;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px] font-medium text-muted-foreground" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

function range(from: number, to: number, step = 1): number[] {
  const out: number[] = [];
  for (let n = from; step > 0 ? n <= to : n >= to; n += step) out.push(n);
  return out;
}

export function WhenDialog({ open, onOpenChange, value, birthDate, today, onSubmit }: Props) {
  const [parts, setParts] = useState<WhenParts | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setParts(parseWhen(value) ?? { precision: "day", date: today });
    setSaving(false);
    setError(null);
  }, [open, value, today]);

  const birthYear = Number(birthDate.slice(0, 4));
  const thisYear = Number(today.slice(0, 4));
  const currentAge = ageAt(birthDate, today);
  const years = useMemo(() => range(thisYear, birthYear, -1), [thisYear, birthYear]);
  const months = useMemo(() => monthNames(), []);

  const spec = parts ? encodeWhen(parts) : value;
  const resolved = resolveWhen(spec, birthDate, today);
  const context = resolved.span ? spanContext(spec, resolved.span, birthDate) : null;

  function switchTo(precision: MemoryPrecision) {
    if (!parts || parts.precision === precision) return;
    const anchor = resolveWhen(encodeWhen(parts), birthDate, today).span ?? { from: today, to: today };
    setParts(partsFor(precision, anchor, birthDate, today));
    setError(null);
  }

  function patch(next: WhenParts) {
    setParts(next);
    setError(null);
  }

  async function submit() {
    if (!resolved.span || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(spec);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.common.unknownError);
    } finally {
      setSaving(false);
    }
  }

  const tw = t.memories.when;

  function controls(p: WhenParts) {
    switch (p.precision) {
      case "day":
        return (
          <Field label={tw.dayLabel}>
            <DateField label={tw.dayLabel} value={p.date} onChange={(v) => v && patch({ precision: "day", date: v })} min={birthDate} max={today} />
          </Field>
        );
      case "month":
        return (
          <div className="grid grid-cols-[1fr_120px] gap-3">
            <Field label={tw.monthLabel}>
              <Select aria-label={tw.monthLabel} value={p.month} onChange={(e) => patch({ ...p, month: Number(e.target.value) })} className="h-10 text-sm">
                {months.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tw.yearLabel}>
              <Select aria-label={tw.yearLabel} value={p.year} onChange={(e) => patch({ ...p, year: Number(e.target.value) })} className="h-10 text-sm tabular-nums">
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        );
      case "season":
        return (
          <div className="flex flex-col gap-4">
            <Field label={tw.seasonLabel}>
              <Segmented<Season>
                label={tw.seasonLabel}
                value={p.season}
                options={SEASONS.map((s) => ({ value: s, label: tw.seasons[s] }))}
                onChange={(season) => patch({ ...p, season })}
                className="w-fit"
              />
            </Field>
            <Field label={tw.yearLabel}>
              <div className="w-44">
                <Select aria-label={tw.yearLabel} value={p.year} onChange={(e) => patch({ ...p, year: Number(e.target.value) })} className="h-10 text-sm tabular-nums">
                  {(p.season === "winter" ? range(thisYear + 1, birthYear, -1) : years).map((y) => (
                    <option key={y} value={y}>
                      {p.season === "winter" ? tw.winterYears(y - 1, y) : y}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
          </div>
        );
      case "year":
        return (
          <Field label={tw.yearLabel}>
            <div className="w-44">
              <Select aria-label={tw.yearLabel} value={p.year} onChange={(e) => patch({ precision: "year", year: Number(e.target.value) })} className="h-10 text-sm tabular-nums">
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
        );
      case "age": {
        const ages = range(0, Math.min(currentAge, MAX_AGE));
        return (
          <div className="grid grid-cols-2 gap-3">
            <Field label={tw.ageFrom}>
              <Select aria-label={tw.ageFrom}
                value={p.from}
                onChange={(e) => {
                  const from = Number(e.target.value);
                  patch({ precision: "age", from, to: Math.max(from, p.to) });
                }}
                className="h-10 text-sm tabular-nums"
              >
                {ages.map((a) => (
                  <option key={a} value={a}>
                    {tw.ageOption(a)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tw.ageTo}>
              <Select aria-label={tw.ageTo} value={p.to} onChange={(e) => patch({ ...p, to: Number(e.target.value) })} className="h-10 text-sm tabular-nums">
                {ages
                  .filter((a) => a >= p.from)
                  .map((a) => (
                    <option key={a} value={a}>
                      {tw.ageOption(a)}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        );
      }
      case "range":
        return (
          <div className="grid grid-cols-2 gap-3">
            <Field label={tw.rangeFrom}>
              <Select aria-label={tw.rangeFrom}
                value={p.from}
                onChange={(e) => {
                  const from = Number(e.target.value);
                  patch({ precision: "range", from, to: Math.max(from + 1, p.to) });
                }}
                className="h-10 text-sm tabular-nums"
              >
                {years
                  .filter((y) => y < thisYear)
                  .map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label={tw.rangeTo}>
              <Select aria-label={tw.rangeTo} value={p.to} onChange={(e) => patch({ ...p, to: Number(e.target.value) })} className="h-10 text-sm tabular-nums">
                {years
                  .filter((y) => y > p.from)
                  .map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        );
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="w-[min(94vw,34rem)]">
        <DialogHeader>
          <DialogTitle>{tw.dialogTitle}</DialogTitle>
          <DialogDescription>{tw.dialogDescription}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-6">
          {parts && (
            <>
              <div className="space-y-2">
                <span className="block text-[12px] font-medium text-muted-foreground">{tw.precisionLabel}</span>
                <Segmented<MemoryPrecision>
                  label={tw.precisionLabel}
                  value={parts.precision}
                  options={PRECISIONS.map((p) => ({ value: p, label: tw.precisions[p] }))}
                  onChange={switchTo}
                  disabled={saving}
                  fill
                />
                <Text variant="small">{tw.hints[parts.precision]}</Text>
              </div>

              <div className={saving ? "pointer-events-none opacity-60" : undefined}>{controls(parts)}</div>

              <div className={cn("flex items-start gap-3", parts.precision === "day" && resolved.span ? "-mt-2 px-0.5" : "rounded-xl border border-border/70 bg-card/50 px-4 py-3.5")} aria-live="polite">
                {resolved.span ? (
                  <>
                    {parts.precision !== "day" && <CalendarRange className="mt-0.5 size-4 shrink-0 text-brand-cyan" aria-hidden="true" />}
                    <div className="min-w-0 space-y-1">
                      {parts.precision !== "day" && <p className="text-[15px] font-medium text-foreground">{whenLabel(spec)}</p>}
                      <p className="text-[12.5px] text-muted-foreground tabular-nums">
                        {parts.precision === "day"
                          ? [
                              new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(parseDay(resolved.span.from)),
                              t.memories.page.lifeYear(lifeYear(birthDate, resolved.span.from)),
                            ].join(" · ")
                          : [`${tw.covers}: ${spanText(resolved.span)}`, context].filter(Boolean).join(" · ")}
                      </p>
                      {parts.precision !== "day" && <p className="pt-1 text-[12.5px] leading-5 text-muted-foreground/90">{tw.approximateNote}</p>}
                    </div>
                  </>
                ) : (
                  <>
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                    <p className="text-[13px] text-foreground">{tw.problems[resolved.problem]}</p>
                  </>
                )}
              </div>

              {error && (
                <p role="alert" className="text-[13px] text-destructive">
                  {error}
                </p>
              )}
            </>
          )}
        </DialogBody>
        <DialogFooter className="justify-end">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
            {t.common.cancel}
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={!resolved.span || saving}>
            {saving && <Loader2 className="animate-spin" />}
            {saving ? t.common.saving : tw.apply}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
