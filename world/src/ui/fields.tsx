import { useEffect, useState, type ReactNode } from "react";
import { Check, Minus, Plus } from "lucide-react";

import { useLang, useUi } from "./i18n";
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
    <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset transition-colors", selected ? "bg-brand-violet text-white ring-brand-violet" : "ring-border")} aria-hidden="true">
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

export function Stepper({ label, hint, value, min, max, step = 1, decimals = 0, unit, top, disabled, invalid, onChange }: { label: string; hint?: string; value: number; min: number; max: number; step?: number; decimals?: number; unit?: string; top?: ReactNode; disabled?: boolean; invalid?: boolean; onChange: (value: number) => void }) {
  const t = useUi();
  const lang = useLang();
  const locale = lang === "tr" ? "tr-TR" : "en-US";
  const show = (v: number) => v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value, locale]);
  const round = (v: number) => Number(v.toFixed(Math.max(decimals, 0)));
  const clamp = (v: number) => round(Math.min(max, Math.max(min, v)));
  const commit = () => {
    const parsed = parseNumber(text, decimals, lang === "tr");
    const next = Number.isFinite(parsed) ? clamp(Math.round(parsed / step) * step) : value;
    onChange(next);
    setText(show(next));
  };
  const button = "grid size-9 shrink-0 cursor-pointer place-items-center text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div data-stepper data-invalid={invalid || undefined} className={cn("rounded-xl bg-background/40 p-3.5 ring-1 ring-inset transition-shadow", invalid ? "ring-destructive/50" : "ring-border/60", disabled && "opacity-50")}>
      {top && <div className="mb-3.5 border-b border-border/50 pb-3.5">{top}</div>}
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-[13px] font-medium text-foreground/90">{label}</span>
        <div className="flex shrink-0 items-center overflow-hidden rounded-lg bg-input ring-1 ring-inset ring-border focus-within:ring-brand-violet/50">
          <button type="button" className={button} onClick={() => onChange(clamp(value - step))} disabled={disabled || value <= min} aria-label={t.stepper.decrease(label)}>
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
                onChange(clamp(value + (e.key === "ArrowUp" ? step : -step)));
              }
            }}
            inputMode="numeric"
            aria-label={label}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value}
            role="spinbutton"
            className="h-9 w-[92px] bg-transparent text-center text-[13px] tabular-nums text-foreground outline-none"
          />
          <button type="button" className={button} onClick={() => onChange(clamp(value + step))} disabled={disabled || value >= max} aria-label={t.stepper.increase(label)}>
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>
      <p data-range className="mt-2 text-[11.5px] leading-4 text-muted-foreground">
        {hint ? `${hint} · ` : ""}
        {t.stepper.range(show(min), show(max))}
        {unit ? ` ${unit}` : ""}
      </p>
    </div>
  );
}
