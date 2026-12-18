import { useState, type ReactNode } from "react";
import { ChevronDown, Info, Stethoscope, type LucideIcon } from "lucide-react";

import type { Band, DnaFile } from "@/lib/api";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Tip } from "@/components/ui/tip";
import { Text } from "@/components/ui/typography";

export function TopicHeader({ title, lead, source, aside }: { title: string; lead: string; source?: DnaFile | null; aside?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-6">
      <div className="min-w-0 space-y-2">
        <Text as="h2" variant="h1">
          {title}
        </Text>
        <p className="max-w-[64ch] text-[14px] leading-6 text-foreground/75">{lead}</p>
        {source && <SourceNote file={source} />}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </header>
  );
}

export function SourceNote({ file }: { file: DnaFile }) {
  const kind = file.kind ? t.dna.files.kinds[file.kind] : "";
  return <p className="text-[12px] text-muted-foreground">{t.dna.topic.source(file.name, kind)}</p>;
}

export function InfoTip({ text, className }: { text: string; className?: string }) {
  return (
    <Tip content={text} align="start">
      <span tabIndex={0} aria-label={text} className={cn("inline-grid size-4 cursor-help place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", className)}>
        <Info className="size-3.5" aria-hidden="true" />
      </span>
    </Tip>
  );
}

export function Term({ label, explain }: { label: ReactNode; explain: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {label}
      <InfoTip text={explain} />
    </span>
  );
}

export function HowToRead({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("overflow-hidden rounded-xl ring-1 ring-inset transition-colors", open ? "bg-brand-cyan/[0.04] ring-brand-cyan/25" : "bg-transparent ring-border/60 hover:ring-brand-cyan/30")}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Info className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
        <span className="flex-1 text-[13px] font-medium text-foreground/90">{t.dna.topic.howToRead}</span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <div className="space-y-4 border-t border-brand-cyan/15 px-4 pt-3 pb-4 text-[13px] leading-5 text-foreground/85">{children}</div>}
    </div>
  );
}

export function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="space-y-1.5">
      {lines.map((line) => (
        <li key={line} className="flex gap-2.5">
          <span className="mt-2 size-1 shrink-0 rounded-full bg-brand-cyan/70" aria-hidden="true" />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

const BAND_ORDER: Band[] = ["very_low", "low", "average", "high", "very_high"];
const BAND_FILL: Record<Band, string> = {
  very_low: "bg-brand-cyan",
  low: "bg-brand-cyan/55",
  average: "bg-foreground/35",
  high: "bg-brand-pink/60",
  very_high: "bg-brand-pink",
};

export function BandScale() {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-5 gap-1">
        {BAND_ORDER.map((b) => (
          <span key={b} className={cn("h-2 rounded-full", BAND_FILL[b])} />
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1 text-center">
        {BAND_ORDER.map((b) => (
          <div key={b} className="space-y-0.5">
            <p className="text-[12px] font-medium text-foreground">{t.dna.bands[b]}</p>
            <p className="text-[11px] leading-4 text-muted-foreground">{t.dna.bandRange[b]}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Group({ title, hint, count, tone = "neutral", children }: { title: string; hint?: string; count?: number; tone?: "neutral" | "attention" | "info"; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2.5">
        <span className={cn("h-4 w-1 rounded-full", tone === "attention" ? "bg-brand-pink" : tone === "info" ? "bg-brand-cyan" : "bg-brand-violet")} aria-hidden="true" />
        <Text as="h3" variant="h3">
          {title}
        </Text>
        {count !== undefined && <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{count}</span>}
        {hint && <InfoTip text={hint} />}
      </div>
      {children}
    </section>
  );
}

const TONES = {
  attention: "bg-[linear-gradient(135deg,color-mix(in_oklab,var(--brand-pink)_10%,transparent),color-mix(in_oklab,var(--brand-violet)_5%,transparent)_70%)] ring-brand-pink/30",
  info: "bg-[linear-gradient(135deg,color-mix(in_oklab,var(--brand-violet)_9%,transparent),color-mix(in_oklab,var(--brand-cyan)_4%,transparent)_70%)] ring-brand-violet/25",
  calm: "bg-card/50 ring-border/70",
  good: "bg-[linear-gradient(135deg,color-mix(in_oklab,var(--brand-cyan)_8%,transparent),transparent_70%)] ring-brand-cyan/25",
} as const;
export type Tone = keyof typeof TONES;

export function Insight({ tone = "calm", title, meta, aside, children, footer }: { tone?: Tone; title: ReactNode; meta?: ReactNode; aside?: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  return (
    <li className={cn("rounded-xl px-4 py-3 ring-1 ring-inset", TONES[tone])}>
      <div className="flex items-center justify-between gap-4 max-md:flex-col max-md:items-start max-md:gap-2">
        <div className="min-w-0 max-md:w-full">
          <p className="truncate text-[14.5px] leading-5 font-semibold text-foreground max-md:whitespace-normal">{title}</p>
          {meta && <div className="mt-0.5 truncate text-[12px] leading-4 text-muted-foreground max-md:whitespace-normal">{meta}</div>}
        </div>
        {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children && <div className="mt-2 text-[13px] leading-5 text-foreground/80">{children}</div>}
      {footer && <div className="mt-2">{footer}</div>}
    </li>
  );
}

export function Calm({ children }: { children: ReactNode }) {
  return <p className={cn("rounded-xl px-4 py-3 text-[13.5px] leading-5 text-foreground/85 ring-1 ring-inset", TONES.good)}>{children}</p>;
}

export function Notice({ children, icon: Icon = Stethoscope }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="relative flex items-center gap-3 overflow-hidden rounded-xl bg-card/60 py-3 pr-4 pl-3 ring-1 ring-inset ring-brand-pink/25">
      <span className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-brand-pink via-brand-violet to-brand-cyan" aria-hidden="true" />
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-pink/12 text-brand-pink ring-1 ring-inset ring-brand-pink/30">
        <Icon className="size-4" />
      </span>
      <p className="text-[12.5px] leading-5 text-foreground/80">{children}</p>
    </div>
  );
}

export function Pill({ tone = "neutral", children, title }: { tone?: "neutral" | "pink" | "cyan" | "violet"; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap ring-1 ring-inset",
        tone === "pink" ? "bg-brand-pink/12 text-brand-pink ring-brand-pink/30" : tone === "cyan" ? "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30" : tone === "violet" ? "bg-brand-violet/14 text-brand-lavender ring-brand-violet/35" : "bg-accent text-foreground/80 ring-border/70",
      )}
    >
      {children}
    </span>
  );
}

export function Genotype({ value, copies }: { value: string | null; copies?: number | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-background/60 px-2 py-1 ring-1 ring-inset ring-border/70">
      <span className="font-mono text-[12.5px] font-medium tracking-wide text-foreground">{value ?? "—"}</span>
      {copies !== undefined && copies !== null && (
        <span className="flex gap-0.5" aria-label={t.dna.health.copies(copies)} title={t.dna.health.copies(copies)}>
          {[0, 1].map((i) => (
            <span key={i} className={cn("size-1.5 rounded-full", i < copies ? "bg-brand-pink" : "bg-foreground/15")} />
          ))}
        </span>
      )}
    </span>
  );
}

export function Times({ value }: { value: number }) {
  const strong = value >= 2;
  const label = t.dna.times(formatDecimal(Math.round(value * 10) / 10));
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("rounded-lg px-2 py-0.5 text-[14px] font-semibold tabular-nums ring-1 ring-inset", strong ? "bg-brand-pink/14 text-brand-pink ring-brand-pink/35" : "bg-brand-violet/14 text-brand-lavender ring-brand-violet/35")}>{label}</span>
      <InfoTip text={t.dna.terms.or} />
    </span>
  );
}

export function ShowAll({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="w-full space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/25 outline-none transition-colors hover:bg-brand-violet/10 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        {open ? t.dna.topic.hideAll : label}
      </button>
      {open && children}
    </div>
  );
}

export const HIGHLIGHTS = 5;

export function Highlights<T>({ items, render, more }: { items: T[]; render: (item: T) => ReactNode; more: (n: number) => string }) {
  const head = items.slice(0, HIGHLIGHTS);
  const rest = items.slice(HIGHLIGHTS);
  return (
    <div className="space-y-2.5">
      <ul className="space-y-2">{head.map(render)}</ul>
      {rest.length > 0 && (
        <ShowAll label={more(rest.length)}>
          <ul className="space-y-2">{rest.map(render)}</ul>
        </ShowAll>
      )}
    </div>
  );
}
