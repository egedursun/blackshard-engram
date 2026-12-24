import { useEffect, useState, type ReactNode } from "react";
import { Check, Minus, Plus } from "lucide-react";

import { locale, t } from "@/i18n";
import { cn } from "@/lib/utils";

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

export function Choice({ selected, onSelect, title, note, meta }: { selected: boolean; onSelect: () => void; title: ReactNode; note?: ReactNode; meta?: ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3.5 py-3 max-md:items-start text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/60 hover:bg-accent/40",
      )}
    >
      <Radio selected={selected} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-foreground max-md:whitespace-normal">{title}</span>
        {note && <span className="block truncate text-[12px] text-muted-foreground max-md:whitespace-normal">{note}</span>}
      </span>
      {meta}
    </button>
  );
}

function parseNumber(text: string): number {
  const digits = text.replace(/[\s.,  ']/g, "");
  return digits === "" || !/^-?\d+$/.test(digits) ? Number.NaN : Number(digits);
}

export function Stepper({ label, hint, value, min, max, step = 1, unit, top, onChange }: { label: string; hint: string; value: number; min: number; max: number; step?: number; unit?: string; top?: ReactNode; onChange: (value: number) => void }) {
  const [text, setText] = useState(value.toLocaleString(locale()));
  useEffect(() => setText(value.toLocaleString(locale())), [value]);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const commit = () => {
    const parsed = parseNumber(text);
    const next = Number.isFinite(parsed) ? clamp(Math.round(parsed / step) * step) : value;
    onChange(next);
    setText(next.toLocaleString(locale()));
  };
  const button = "grid size-9 shrink-0 cursor-pointer place-items-center text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div className="rounded-xl bg-background/40 p-3.5 ring-1 ring-inset ring-border/60">
      {top && <div className="mb-3.5 border-b border-border/50 pb-3.5">{top}</div>}
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-[13px] font-medium text-foreground/90">{label}</span>
        <div className="flex shrink-0 items-center overflow-hidden rounded-lg bg-input ring-1 ring-inset ring-border focus-within:ring-brand-violet/50">
          <button type="button" className={button} onClick={() => onChange(clamp(value - step))} disabled={value <= min} aria-label={t.chat.settings.decrease(label)}>
            <Minus className="size-3.5" />
          </button>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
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
          <button type="button" className={button} onClick={() => onChange(clamp(value + step))} disabled={value >= max} aria-label={t.chat.settings.increase(label)}>
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>
      {hint && (
        <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground">
          {hint}
          {unit ? ` (${unit})` : ""}
        </p>
      )}
    </div>
  );
}
