import { useEffect, useState, type ReactNode } from "react";

import { api, toBackendError, type Band, type DnaFile, type DnaSectionName, type Strength } from "@/lib/api";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export const PAGE = 20;

export interface Loaded<T> {
  value: T | null;
  source: DnaFile | null;
  error: string | null;
  loading: boolean;
}

export function useSection<T>(section: DnaSectionName, revision: number): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ value: null, source: null, error: null, loading: true });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    api
      .dnaSection<T>(section)
      .then((r) => alive && setState({ value: r.value, source: r.source, error: null, loading: false }))
      .catch((err) => alive && setState({ value: null, source: null, error: toBackendError(err).message, loading: false }));
    return () => {
      alive = false;
    };
  }, [section, revision]);
  return state;
}

export function usePaged<T>(items: T[], resetKey: unknown = null) {
  const [count, setCount] = useState(PAGE);
  useEffect(() => setCount(PAGE), [resetKey]);
  const rest = Math.max(0, items.length - count);
  return {
    visible: items.slice(0, count),
    more: rest > 0 ? <MoreButton count={Math.min(PAGE, rest)} onClick={() => setCount((c) => c + PAGE)} /> : null,
  };
}

function MoreButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <div className="flex justify-center pt-3">
      <Button variant="ghost" size="sm" onClick={onClick}>
        {t.dna.more(count)}
      </Button>
    </div>
  );
}

export function capitalize(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1) : text;
}

export function percent(value: number, digits = 1): string {
  return `${formatDecimal(Math.round(value * 100 * 10 ** digits) / 10 ** digits)}`;
}

const SHARE_COLORS = ["bg-brand-violet", "bg-brand-cyan", "bg-brand-lavender", "bg-success", "bg-warning", "bg-foreground/40"];

export function ShareBars({ shares, names, faded = [] }: { shares: Record<string, number>; names: Record<string, string>; faded?: string[] }) {
  const entries = Object.entries(shares)
    .filter(([, v]) => v > 0.0005)
    .sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-4">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-foreground/[0.06]" aria-hidden="true">
        {entries.map(([key, value], i) => (
          <div key={key} className={cn("h-full first:rounded-l-full last:rounded-r-full", SHARE_COLORS[Math.min(i, SHARE_COLORS.length - 1)])} style={{ width: `${value * 100}%` }} />
        ))}
      </div>
      <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
        {entries.map(([key, value], i) => (
          <li key={key} className="flex items-center gap-2.5 text-[13.5px]">
            <span className={cn("size-2.5 shrink-0 rounded-full", SHARE_COLORS[Math.min(i, SHARE_COLORS.length - 1)])} />
            <span className={cn("min-w-0 flex-1 truncate", faded.includes(key) ? "text-muted-foreground" : "text-foreground")}>
              {names[key] ?? key}
              {faded.includes(key) && <span className="text-muted-foreground"> *</span>}
            </span>
            <span className="tabular-nums text-muted-foreground">{t.dna.percent(percent(value))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const BANDS: Band[] = ["very_low", "low", "average", "high", "very_high"];

export function BandMeter({ band }: { band: Band }) {
  const index = BANDS.indexOf(band);
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex gap-[3px]" aria-hidden="true">
        {BANDS.map((b, i) => (
          <span key={b} className={cn("h-2 w-5 rounded-[3px]", i === index ? (i === 2 ? "bg-foreground/60" : i > 2 ? "bg-brand-violet" : "bg-brand-cyan") : "bg-foreground/[0.08]")} />
        ))}
      </div>
      <span className="w-[76px] text-[12.5px] font-medium text-foreground">{t.dna.bands[band]}</span>
    </div>
  );
}

const STRENGTH_LEVEL: Record<Strength, number> = { weak: 1, moderate: 2, strong: 3 };

export function StrengthMark({ strength }: { strength: Strength }) {
  const level = STRENGTH_LEVEL[strength];
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground" title={t.dna.strengths[strength]}>
      <span className="flex items-end gap-[2px]" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={cn("w-[3px] rounded-sm", n <= level ? "bg-brand-lavender" : "bg-foreground/[0.12]")} style={{ height: 4 + n * 3 }} />
        ))}
      </span>
      {t.dna.strengths[strength]}
    </span>
  );
}

export function SourceLine({ source }: { source: DnaFile | null }) {
  if (!source) return null;
  return <Text variant="caption">{t.dna.source(source.name)}</Text>;
}

export function Panel({ title, description, aside, children, className }: { title: string; description?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 space-y-4", className)}>
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <Text as="h3" variant="h3">
            {title}
          </Text>
          {description && <Text variant="small">{description}</Text>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

export function Empty() {
  return <Text variant="small">{t.dna.none}</Text>;
}

export function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-warning/[0.07] px-4 py-3 text-[13px] leading-5 text-foreground/85 ring-1 ring-inset ring-warning/25">{children}</p>;
}
