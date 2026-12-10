import { useState, type ReactNode } from "react";
import { ArrowRight, ChevronDown, Info, type LucideIcon } from "lucide-react";

import type { DnaFile } from "@/lib/api";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Tip } from "@/components/ui/tip";
import { Text } from "@/components/ui/typography";

export function TopicHeader({ title, lead, source }: { title: string; lead: string; source?: DnaFile | null }) {
  return (
    <header className="space-y-2">
      <Text as="h2" variant="h1">
        {title}
      </Text>
      <p className="max-w-[68ch] text-[14.5px] leading-6 text-foreground/80">{lead}</p>
      {source && <SourceNote file={source} />}
    </header>
  );
}

export function SourceNote({ file }: { file: DnaFile }) {
  const kind = file.kind ? t.dna.files.kinds[file.kind] : null;
  return (
    <p className="text-[12px] text-muted-foreground">
      {t.dna.topic.source(file.name, kind ?? "")}
    </p>
  );
}

export function Term({ label, explain }: { label: ReactNode; explain: string }) {
  return (
    <Tip content={explain} align="start">
      <span tabIndex={0} className="inline-flex cursor-help items-center gap-1 underline decoration-dotted decoration-foreground/30 underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label}
        <Info className="size-3 text-muted-foreground" aria-hidden="true" />
      </span>
    </Tip>
  );
}

export function HowToRead({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl bg-brand-cyan/[0.04] ring-1 ring-inset ring-brand-cyan/20">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Info className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
        <span className="flex-1 text-[13.5px] font-medium text-foreground">{t.dna.topic.howToRead}</span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <div className="space-y-3 border-t border-brand-cyan/15 px-4 pt-3 pb-4 text-[13px] leading-5 text-foreground/85">{children}</div>}
    </div>
  );
}

export function Group({ title, hint, count, children }: { title: string; hint?: string; count?: number; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline gap-2">
        <Text as="h3" variant="h3">
          {title}
        </Text>
        {count !== undefined && <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{count}</span>}
      </div>
      {hint && <Text variant="small">{hint}</Text>}
      {children}
    </section>
  );
}

const TONES = {
  attention: "bg-warning/[0.06] ring-warning/30",
  info: "bg-brand-violet/[0.05] ring-brand-violet/25",
  calm: "bg-background/40 ring-border/70",
  good: "bg-success/[0.05] ring-success/25",
} as const;

export function Insight({ tone = "calm", title, meta, aside, children, action }: { tone?: keyof typeof TONES; title: ReactNode; meta?: ReactNode; aside?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <li className={cn("space-y-2 rounded-xl px-4 py-3.5 ring-1 ring-inset", TONES[tone])}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <p className="text-[14.5px] leading-5 font-semibold text-foreground">{title}</p>
          {meta && <p className="text-[12px] leading-4 text-muted-foreground">{meta}</p>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {children && <div className="text-[13.5px] leading-5 text-foreground/85">{children}</div>}
      {action}
    </li>
  );
}

export function Calm({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-success/[0.05] px-4 py-3 text-[13.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-success/20">{children}</p>;
}

export function ShowAll({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-[13px] font-medium text-brand-lavender outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
        {open ? t.dna.topic.hideAll : label}
      </button>
      {open && children}
    </div>
  );
}

export function GoTo({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex cursor-pointer items-center gap-1 text-[12.5px] font-medium text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
      {label} <ArrowRight className="size-3.5" />
    </button>
  );
}

export function TopicIcon({ icon: Icon, tone = "violet" }: { icon: LucideIcon; tone?: "violet" | "warning" | "cyan" }) {
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset",
        tone === "warning" ? "bg-warning/10 text-warning ring-warning/30" : tone === "cyan" ? "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30" : "bg-brand-violet/12 text-brand-lavender ring-brand-violet/30",
      )}
    >
      <Icon className="size-[18px]" />
    </span>
  );
}

export const HIGHLIGHTS = 5;

export function Highlights<T>({ items, render, more }: { items: T[]; render: (item: T) => ReactNode; more: (n: number) => string }) {
  const head = items.slice(0, HIGHLIGHTS);
  const rest = items.slice(HIGHLIGHTS);
  return (
    <div className="space-y-2.5">
      <ul className="space-y-2.5">{head.map(render)}</ul>
      {rest.length > 0 && (
        <ShowAll label={more(rest.length)}>
          <ul className="space-y-2.5">{rest.map(render)}</ul>
        </ShowAll>
      )}
    </div>
  );
}
