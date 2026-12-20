import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Loader2, TriangleAlert } from "lucide-react";

import { locale, t } from "@/i18n";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { errorText } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";

type Every = "day" | "weekdays" | "weekends" | "days" | "hour" | "month";
interface Plan {
  every: Every;
  time: string;
  days: number[];
  minute: number;
  date: number;
}

const EVERY: Every[] = ["day", "weekdays", "weekends", "days", "hour", "month"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const FIELD_KEYS = ["minute", "hour", "dom", "month", "dow"] as const;
const FIELD_TONES = ["text-brand-cyan", "text-brand-lavender", "text-brand-pink", "text-success", "text-warning"];
const DEFAULT_PLAN: Plan = { every: "weekdays", time: "09:00", days: [1], minute: 0, date: 1 };

const pad = (n: number) => String(n).padStart(2, "0");

function clock(time: string): [number, number] {
  const [h, m] = time.split(":").map(Number);
  return [Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0];
}

export function cronOf(plan: Plan): string {
  const [h, m] = clock(plan.time);
  switch (plan.every) {
    case "day":
      return `${m} ${h} * * *`;
    case "weekdays":
      return `${m} ${h} * * 1-5`;
    case "weekends":
      return `${m} ${h} * * 0,6`;
    case "days":
      return `${m} ${h} * * ${[...plan.days].sort((a, b) => a - b).join(",")}`;
    case "hour":
      return `${plan.minute} * * * *`;
    case "month":
      return `${m} ${h} ${plan.date} * *`;
  }
}

export function planOf(expr: string): Plan | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5 || !parts.slice(0, 3).every((p) => p === "*" || /^\d{1,2}$/.test(p)) || parts[3] !== "*") return null;
  const [mi, ho, dom, , dow] = parts;
  const minute = Number(mi);
  if (mi === "*" || minute > 59) return null;
  if (ho === "*") return dom === "*" && dow === "*" ? { ...DEFAULT_PLAN, every: "hour", minute } : null;
  const hour = Number(ho);
  if (hour > 23) return null;
  const time = `${pad(hour)}:${pad(minute)}`;
  if (dom !== "*") {
    const date = Number(dom);
    return dow === "*" && date >= 1 && date <= 31 ? { ...DEFAULT_PLAN, every: "month", time, date } : null;
  }
  if (dow === "*") return { ...DEFAULT_PLAN, every: "day", time };
  if (dow === "1-5") return { ...DEFAULT_PLAN, every: "weekdays", time };
  if (dow === "0,6" || dow === "6,0") return { ...DEFAULT_PLAN, every: "weekends", time };
  if (/^[0-7](,[0-7])*$/.test(dow)) return { ...DEFAULT_PLAN, every: "days", time, days: [...new Set(dow.split(",").map((d) => Number(d) % 7))] };
  return null;
}

function weekdayName(day: number): string {
  return new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(new Date(2026, 10, 1 + day));
}

function usePreview(expr: string): { next: number[]; error: string | null; failed: string | null; checking: boolean; retry: () => void } {
  const [state, setState] = useState<{ expr: string; next: number[]; error: string | null; failed: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const handle = window.setTimeout(() => {
      api
        .cronPreview(expr)
        .then((r) => live && setState({ expr, next: r.next, error: r.error, failed: null }))
        .catch((err) => live && setState({ expr, next: [], error: null, failed: errorText(err) }));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(handle);
    };
  }, [expr, attempt]);
  const retry = () => {
    setState(null);
    setAttempt((n) => n + 1);
  };
  if (!state || state.expr !== expr) return { next: [], error: null, failed: null, checking: true, retry };
  return { next: state.next, error: state.error, failed: state.failed, checking: false, retry };
}

export function CronFields({ expr }: { expr: string }) {
  const S = t.automation.dialog.schedule;
  const parts = expr.trim().split(/\s+/).filter(Boolean);
  return (
    <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
      {FIELD_KEYS.map((key, i) => (
        <div key={key} className="min-w-0 rounded-md bg-background/50 px-2 py-1.5 text-center ring-1 ring-inset ring-border/60">
          <div className={cn("truncate font-mono text-[13px] font-medium", parts[i] ? FIELD_TONES[i] : "text-muted-foreground/50")}>{parts[i] ?? "·"}</div>
          <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground max-md:whitespace-normal max-md:leading-tight">{S.fields[key]}</div>
        </div>
      ))}
    </div>
  );
}

export function describeCron(expr: string): string | null {
  const S = t.automation.dialog.schedule;
  const plan = planOf(expr);
  if (!plan) return null;
  if (plan.every === "hour") return S.minuteOption(pad(plan.minute));
  const head = plan.every === "days" ? WEEK.filter((d) => plan.days.includes(d)).map(weekdayName).join(", ") : plan.every === "month" ? S.dateOption(plan.date) : S.plans[plan.every];
  return `${head} · ${plan.time}`;
}

export function CronField({ value, onChange, onValidity }: { value: string; onChange: (value: string) => void; onValidity: (valid: boolean) => void }) {
  const S = t.automation.dialog.schedule;
  const parsed = useMemo(() => planOf(value), [value]);
  const [mode, setMode] = useState<"easy" | "expr">(parsed ? "easy" : "expr");
  const [plan, setPlan] = useState<Plan>(parsed ?? DEFAULT_PLAN);
  const preview = usePreview(value);
  const noDays = mode === "easy" && plan.every === "days" && plan.days.length === 0;
  const valid = !noDays && !preview.checking && !preview.error && preview.next.length > 0;

  useEffect(() => onValidity(valid), [valid, onValidity]);

  const update = (patch: Partial<Plan>) => {
    const next = { ...plan, ...patch };
    setPlan(next);
    if (!(next.every === "days" && next.days.length === 0)) onChange(cronOf(next));
  };

  const switchMode = (next: "easy" | "expr") => {
    if (next === "easy") {
      const from = planOf(value);
      const use = from ?? plan;
      setPlan(use);
      onChange(cronOf(use));
    }
    setMode(next);
  };

  return (
    <div className="space-y-3">
      <Segmented value={mode} onChange={switchMode} label={S.modeLabel} options={[{ value: "easy", label: S.modes.easy }, { value: "expr", label: S.modes.expr }]} />
      {mode === "easy" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[12.5px] font-medium text-foreground/90">{S.every}</span>
              <Select value={plan.every} onChange={(e) => update({ every: e.target.value as Every })}>
                {EVERY.map((key) => (
                  <option key={key} value={key}>
                    {S.plans[key]}
                  </option>
                ))}
              </Select>
            </label>
            {plan.every === "hour" ? (
              <label className="space-y-1">
                <span className="block text-[12.5px] font-medium text-foreground/90">{S.minute}</span>
                <Select value={plan.minute} onChange={(e) => update({ minute: Number(e.target.value) })}>
                  {[...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), plan.minute])]
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <option key={m} value={m}>
                        {S.minuteOption(pad(m))}
                      </option>
                    ))}
                </Select>
              </label>
            ) : (
              <label className="space-y-1">
                <span className="block text-[12.5px] font-medium text-foreground/90">{S.time}</span>
                <Select value={plan.time} onChange={(e) => update({ time: e.target.value })} className="tabular-nums">
                  {[...new Set([...Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`), plan.time])]
                    .sort()
                    .map((time) => (
                      <option key={time} value={time}>
                        {time}
                      </option>
                    ))}
                </Select>
              </label>
            )}
          </div>
          {plan.every === "days" && (
            <div className="space-y-1.5">
              <span className="block text-[12.5px] font-medium text-foreground/90">{S.days}</span>
              <div role="group" aria-label={S.days} className="grid grid-cols-7 gap-1.5">
                {WEEK.map((day) => {
                  const on = plan.days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      onClick={() => update({ days: on ? plan.days.filter((d) => d !== day) : [...plan.days, day] })}
                      className={cn(
                        "h-8 cursor-pointer rounded-lg text-[12px] capitalize ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                        on ? "bg-brand-violet/20 font-medium text-foreground ring-brand-violet/45" : "bg-background/40 text-muted-foreground ring-border/70 hover:bg-accent/60",
                      )}
                    >
                      {weekdayName(day)}
                    </button>
                  );
                })}
              </div>
              {noDays && <p className="text-[11.5px] text-destructive">{S.pickDay}</p>}
            </div>
          )}
          {plan.every === "month" && (
            <label className="block space-y-1">
              <span className="block text-[12.5px] font-medium text-foreground/90">{S.date}</span>
              <Select value={plan.date} onChange={(e) => update({ date: Number(e.target.value) })}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {S.dateOption(d)}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <Input id="trigger-cron" value={value} onChange={(e) => onChange(e.target.value)} placeholder={t.automation.dialog.cronPlaceholder} aria-invalid={Boolean(preview.error) || undefined} aria-label={S.modes.expr} className="font-mono tracking-wide" spellCheck={false} autoComplete="off" />
          <CronFields expr={value} />
          <p className="text-[11.5px] leading-5 text-muted-foreground">{S.fieldsHelp}</p>
        </div>
      )}
      <div className={cn("rounded-lg px-3 py-2.5 ring-1 ring-inset", preview.error && !preview.checking ? "bg-destructive/[0.06] ring-destructive/25" : "bg-background/40 ring-border/60")} aria-live="polite">
        {preview.checking ? (
          <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {S.checking}
          </p>
        ) : preview.failed ? (
          <InlineError message={`${S.previewFailed} ${preview.failed}`} onRetry={preview.retry} />
        ) : preview.error ? (
          <p className="flex items-start gap-2 text-[12px] leading-5 text-destructive">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {S.invalid}. {value.trim().split(/\s+/).filter(Boolean).length !== 5 ? S.fieldCount(value.trim().split(/\s+/).filter(Boolean).length) : S.badValue}
            </span>
          </p>
        ) : (
          <div className="space-y-1.5">
            <p className="flex items-center gap-2 text-[11.5px] font-medium text-muted-foreground">
              <CalendarClock className="size-3.5" /> {S.next} · {S.local}
            </p>
            <ol className="flex flex-wrap gap-1.5">
              {preview.next.map((ms) => (
                <li key={ms} className="rounded-md bg-brand-violet/10 px-2 py-0.5 text-[12px] text-foreground/90 tabular-nums ring-1 ring-inset ring-brand-violet/25">
                  {new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(ms)} · {formatDateTime(ms)}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
