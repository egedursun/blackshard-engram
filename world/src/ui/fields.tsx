import { useEffect, useState, type ReactNode } from "react";
import { Check, Minus, Plus } from "lucide-react";

import { useLang, useUi } from "./i18n";
import { Toggle } from "./toggle";
import { cn } from "./utils";

export function Field({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-[13.5px] font-semibold text-foreground">{title}</h3>
        {description && <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function Radio({ selected }: { selected: boolean }) {
  return (
    <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset transition-colors", selected ? "bg-primary-from text-primary-foreground ring-primary-from" : "ring-border")} aria-hidden="true">
      {selected && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

export function Choice({ selected, onSelect, title, note, meta, disabled }: { selected: boolean; onSelect: () => void; title: ReactNode; note?: ReactNode; meta?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3.5 py-3 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/60 hover:bg-accent/40",
      )}
    >
      <Radio selected={selected} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground [overflow-wrap:anywhere]">{title}</span>
        {note && <span className="mt-0.5 block text-[12px] leading-[1.35] text-muted-foreground">{note}</span>}
      </span>
      {meta}
    </button>
  );
}

function parseNumber(text: string, decimals: number, comma: boolean): number {
  if (decimals === 0) {
    const digits = text.replace(/[\s.,  ']/g, "");
    return digits === "" || !/^-?\d+$/.test(digits) ? Number.NaN : Number(digits);
  }
  const plain = text.replace(/[\s  ']/g, "").replace(comma ? /\./g : /,/g, "").replace(",", ".");
  return plain === "" || !/^-?\d+(\.\d+)?$/.test(plain) ? Number.NaN : Number(plain);
}

export function Group({ children, className, ...rest }: { children: ReactNode; className?: string } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <div {...rest} className={cn("divide-y divide-border/50 overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60", className)}>
      {children}
    </div>
  );
}

export function Note({ icon, children, tone = "muted", ...rest }: { icon?: ReactNode; children: ReactNode; tone?: "muted" | "warning" } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <p {...rest} className={cn("flex items-start gap-2 bg-foreground/[0.02] px-4 py-2.5 text-[12px] leading-5 tabular-nums", tone === "warning" ? "text-warning" : "text-foreground/75")}>
      {icon && <span className="mt-[3px] shrink-0 text-brand-lavender [&>svg]:size-3.5" aria-hidden="true">{icon}</span>}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export function ToggleRow({ label, description, checked, onChange, disabled }: { label: string; description?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <div data-toggle-row className={cn("flex items-start justify-between gap-6 px-4 py-3.5", disabled && "opacity-50")}>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-foreground/90">{label}</p>
        {description && <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{description}</p>}
      </div>
      <Toggle hideLabel checked={checked} onChange={onChange} label={label} disabled={disabled} className="shrink-0 pt-0.5" />
    </div>
  );
}

export function Row({ label, hint, children, className, disabled }: { label: string; hint?: ReactNode; children: ReactNode; className?: string; disabled?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-4 py-3.5", className)}>
      <div className="min-w-0 flex-1 basis-[220px]">
        <p className={cn("text-[13px] font-medium", disabled ? "text-muted-foreground" : "text-foreground/90")}>{label}</p>
        {hint && <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{hint}</p>}
      </div>
      <div className={cn("shrink-0", disabled && "opacity-50")}>{children}</div>
    </div>
  );
}

type NumberProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  format?: (value: number) => string;
  move?: (value: number, direction: 1 | -1) => number;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (value: number) => void;
};

function useShow(decimals: number, format?: (value: number) => string) {
  const lang = useLang();
  const locale = lang === "tr" ? "tr-TR" : "en-US";
  return { lang, locale, show: (v: number) => (format ? format(v) : v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })) };
}

export function NumberControl({ label, value, min, max, step = 1, decimals = 0, format, move, disabled, invalid, onChange }: NumberProps) {
  const t = useUi();
  const { lang, locale, show } = useShow(decimals, format);
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value, locale]);
  const round = (v: number) => Number(v.toFixed(Math.max(decimals, 0)));
  const clamp = (v: number) => round(Math.min(max, Math.max(min, v)));
  const nudge = (direction: 1 | -1) => clamp(move ? move(value, direction) : value + direction * step);
  const commit = () => {
    if (format) return;
    const parsed = parseNumber(text, decimals, lang === "tr");
    const next = Number.isFinite(parsed) ? clamp(Math.round(parsed / step) * step) : value;
    onChange(next);
    setText(show(next));
  };
  const button = "grid size-9 shrink-0 cursor-pointer place-items-center text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div className={cn("flex w-[164px] shrink-0 items-center overflow-hidden rounded-lg bg-input ring-1 ring-inset focus-within:ring-brand-violet/50", invalid ? "ring-destructive/60" : "ring-border")}>
      <button type="button" className={button} onClick={() => onChange(nudge(-1))} disabled={disabled || value <= min} aria-label={t.stepper.decrease(label)}>
        <Minus className="size-3.5" />
      </button>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        disabled={disabled}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(nudge(e.key === "ArrowUp" ? 1 : -1));
          }
        }}
        inputMode="numeric"
        readOnly={format !== undefined}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format ? text : undefined}
        aria-invalid={invalid || undefined}
        role="spinbutton"
        className="h-9 w-0 min-w-0 flex-1 bg-transparent text-center text-[13px] tabular-nums text-foreground outline-none"
      />
      <button type="button" className={button} onClick={() => onChange(nudge(1))} disabled={disabled || value >= max} aria-label={t.stepper.increase(label)}>
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

export function RangeText({ min, max, unit, decimals = 0, format }: { min: number; max: number; unit?: string; decimals?: number; format?: (value: number) => string }) {
  const t = useUi();
  const { show } = useShow(decimals, format);
  return (
    <span data-range className="text-[11.5px] leading-4 text-muted-foreground tabular-nums">
      {t.stepper.range(show(min), show(max))}
      {unit ? ` ${unit}` : ""}
    </span>
  );
}

export function Stepper({ hint, effect, lead, unit, ...control }: NumberProps & { hint?: ReactNode; effect?: ReactNode; lead?: ReactNode; unit?: string }) {
  return (
    <div data-stepper data-invalid={control.invalid || undefined} className={cn("flex flex-wrap items-center justify-between gap-x-8 gap-y-2.5 px-4 py-3.5 transition-colors", control.invalid && "bg-destructive/[0.06]")}>
      <div className="min-w-0 flex-1 basis-[240px]">
        <p className={cn("text-[13px] font-medium", control.disabled ? "text-muted-foreground" : "text-foreground/90")}>{control.label}</p>
        {hint && <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{hint}</p>}
        {lead}
        {effect && !control.disabled && (
          <p data-effect className="mt-1.5 text-[12px] leading-5 font-medium text-brand-lavender/90">
            {effect}
          </p>
        )}
      </div>
      <div className="flex w-[164px] shrink-0 flex-col items-center gap-1.5">
        <div className={cn("w-full", control.disabled && "opacity-50")}>
          <NumberControl {...control} />
        </div>
        <RangeText min={control.min} max={control.max} unit={unit} decimals={control.decimals} format={control.format} />
      </div>
    </div>
  );
}
