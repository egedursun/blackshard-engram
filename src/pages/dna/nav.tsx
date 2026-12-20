import { useMemo } from "react";
import { FolderOpen, Globe2, HeartPulse, LayoutGrid, Loader2, Network, Pill, ShieldAlert, Sparkles, Target, type LucideIcon } from "lucide-react";

import { formatInteger } from "@/lib/format";
import type { DnaState } from "@/lib/use-dna";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { percent } from "./shared";
import { Bar } from "@/components/ui/skeleton";
import { alteredGenes, clinvarGroups, notableHighlights, scoreGroups } from "./insights";
import { diseaseScores, readMarkers, stateOf, TOPIC_SECTIONS, type Results, type SectionState } from "./use-results";

export const TOPICS = ["files", "summary", "ancestry", "lineages", "findings", "risks", "variants", "traits", "drugs"] as const;
export type TopicKey = (typeof TOPICS)[number];
export const isTopic = (v: unknown): v is TopicKey => TOPICS.includes(v as TopicKey);

const RESULT_TOPICS = TOPICS.filter((k) => k !== "files");
const ICONS: Record<Exclude<TopicKey, "files">, LucideIcon> = { summary: LayoutGrid, ancestry: Globe2, lineages: Network, findings: ShieldAlert, risks: HeartPulse, variants: Target, traits: Sparkles, drugs: Pill };

interface Line {
  sub: string;
  attention: number;
  state: SectionState;
}

function lines(r: Results): Record<Exclude<TopicKey, "files">, Line> {
  const regional = r.regional.value;
  const top = regional ? Object.entries(regional.shares).sort((a, b) => b[1] - a[1])[0] : null;
  const groups = clinvarGroups(r.clinvar.value ?? []);
  const risks = scoreGroups(diseaseScores(r));
  const altered = alteredGenes(r.drugs.value?.genes ?? []);
  const variants = notableHighlights(r.notable.value ?? []);
  const mt = r.mtdna.value?.haplogroup;
  const y = r.y.value?.haplogroup;
  const N = t.dna.navSub;
  const line = (key: Exclude<TopicKey, "files">, sub: string, attention: number): Line => {
    const state = key === "summary" ? "ready" : stateOf(r, TOPIC_SECTIONS[key]);
    return state === "ready" ? { sub, attention, state } : { sub: "", attention: 0, state };
  };
  return {
    summary: line("summary", N.summary, 0),
    ancestry: line("ancestry", top ? `${t.dna.regional.names[top[0]] ?? top[0]} ${t.dna.percent(percent(top[1], 0))}` : "—", 0),
    lineages: line("lineages", [mt, y].filter(Boolean).join(" · ") || "—", 0),
    findings: line("findings", groups.doctor.length + groups.carrier.length > 0 ? N.findings(groups.doctor.length, groups.carrier.length) : N.findingsNone, groups.doctor.length),
    risks: line("risks", N.risks(risks.raised.length), risks.alarming.length),
    variants: line("variants", N.variants(variants.length), 0),
    traits: line("traits", N.traits(readMarkers(r).filter((m) => m.category === "trait").length), 0),
    drugs: line("drugs", altered.length > 0 ? N.drugs(altered.length) : N.drugsNone, altered.length),
  };
}

function SourceCard({ dna, active, onClick }: { dna: DnaState; active: boolean; onClick: () => void }) {
  const best = dna.files.find((f) => f.id === dna.best);
  const running = dna.files.find((f) => f.status === "running" || dna.progress[f.id]?.status === "running");
  const event = running ? dna.progress[running.id] : undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative w-full cursor-pointer overflow-hidden rounded-2xl p-3.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-brand-violet/[0.12] ring-brand-violet/45" : "bg-card/60 ring-border/70 hover:ring-brand-violet/35",
      )}
    >
      <span className="pointer-events-none absolute -top-12 -right-10 size-32 rounded-full bg-brand-violet/20 blur-3xl" aria-hidden="true" />
      <span className="relative flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/35">
          {running ? <Loader2 className="size-[17px] animate-spin text-brand-cyan" /> : <FolderOpen className="size-[17px]" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-medium text-foreground">{t.dna.nav.files}</span>
            <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{formatInteger(dna.files.length)}</span>
          </span>
          <span className="block truncate text-[12px] text-muted-foreground">{running ? t.dna.strip.analysing(running.name) : best ? t.dna.strip.best(best.name) : t.dna.strip.files(dna.files.length)}</span>
        </span>
      </span>
      {running && (
        <span className="relative mt-3 block space-y-1.5">
          <span className="block h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]">
            <span className="block h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-700" style={{ width: `${Math.round((event?.progress ?? 0) * 100)}%` }} />
          </span>
          {event?.part && event.parts ? <span className="block text-[11px] tabular-nums text-muted-foreground">{t.dna.files.steps.chromosome(formatInteger(event.part), formatInteger(event.parts))}</span> : null}
        </span>
      )}
    </button>
  );
}

export function TopicNav({ topic, onChange, results, dna }: { topic: TopicKey; onChange: (topic: TopicKey) => void; results: Results; dna: DnaState }) {
  const info = useMemo(() => lines(results), [results]);
  return (
    <nav aria-label={t.dna.nav.label} className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1 scrollbar-thin">
      <SourceCard dna={dna} active={topic === "files"} onClick={() => onChange("files")} />
      <ul className="space-y-0.5">
        {RESULT_TOPICS.map((key) => {
          const active = key === topic;
          const Icon = ICONS[key];
          const line = info[key];
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => onChange(key)}
                aria-current={active ? "page" : undefined}
                className={cn("relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-accent" : "hover:bg-accent/50")}
              >
                {active && <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", active ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "bg-background/50 text-muted-foreground ring-border/70")}>
                  <Icon className="size-[17px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-foreground">{t.dna.nav[key]}</span>
                  {line.state === "loading" ? (
                    <span className="flex h-[18px] items-center"><Bar className="h-2.5 w-28" /></span>
                  ) : line.state === "error" ? (
                    <span className="block truncate text-[12px] text-destructive/80">— {t.ui.loadError.valueUnknown}</span>
                  ) : (
                    <span className="block truncate text-[12px] text-muted-foreground">{line.sub}</span>
                  )}
                </span>
                {line.attention > 0 && (
                  <span className="shrink-0 rounded-full bg-brand-pink/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-brand-pink ring-1 ring-inset ring-brand-pink/35" title={t.dna.navSub.attentionHint}>
                    {formatInteger(line.attention)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
