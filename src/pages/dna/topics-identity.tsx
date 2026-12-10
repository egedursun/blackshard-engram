import { useMemo } from "react";
import { ArrowRight, Dna, Globe2, HeartPulse, Pill, ShieldAlert, Sparkles, type LucideIcon } from "lucide-react";

import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Text } from "@/components/ui/typography";
import { Empty, percent, ShareBars } from "./shared";
import { Group, HowToRead, Term, TopicHeader } from "./topic";
import { alteredGenes, clinvarGroups, scoreGroups } from "./insights";
import { diseaseScores, readMarkers, type Results } from "./use-results";
import type { TopicKey } from "./nav";

function trailOf(lineage: string[] | undefined): string[] {
  const steps = (lineage ?? []).filter(Boolean);
  return steps.length > 6 ? [steps[0], "…", ...steps.slice(-4)] : steps;
}

function SummaryCard({ icon: Icon, tone, title, text, onOpen }: { icon: LucideIcon; tone: "calm" | "attention" | "info"; title: string; text: string; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "group flex h-full w-full cursor-pointer items-start gap-3.5 rounded-xl px-4 py-4 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          tone === "attention" ? "bg-warning/[0.06] ring-warning/30 hover:bg-warning/[0.1]" : tone === "info" ? "bg-brand-violet/[0.05] ring-brand-violet/25 hover:bg-brand-violet/[0.09]" : "bg-background/40 ring-border/70 hover:bg-accent/40",
        )}
      >
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", tone === "attention" ? "bg-warning/10 text-warning ring-warning/30" : "bg-brand-violet/12 text-brand-lavender ring-brand-violet/30")}>
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block text-[12px] font-medium text-muted-foreground">{title}</span>
          <span className="block text-[14.5px] leading-5 text-foreground">{text}</span>
        </span>
        <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </button>
    </li>
  );
}

export function SummaryTopic({ results, onOpen }: { results: Results; onOpen: (topic: TopicKey) => void }) {
  const S = t.dna.summary;
  const N = t.dna.nav;
  const regional = results.regional.value;
  const top = regional ? Object.entries(regional.shares).sort((a, b) => b[1] - a[1])[0] : null;
  const groups = useMemo(() => clinvarGroups(results.clinvar.value ?? []), [results.clinvar.value]);
  const risks = useMemo(() => scoreGroups(diseaseScores(results)), [results]);
  const altered = useMemo(() => alteredGenes(results.drugs.value?.genes ?? []), [results.drugs.value]);
  const markers = readMarkers(results).filter((m) => m.category === "trait").length;
  const mt = results.mtdna.value?.haplogroup ?? null;
  const y = results.y.value?.haplogroup ?? null;
  const findingsText = [groups.doctor.length > 0 ? S.doctor(groups.doctor.length) : null, groups.carrier.length > 0 ? S.carrier(groups.carrier.length) : null].filter(Boolean).join(" ") || S.findingsNone;

  return (
    <div className="space-y-6">
      <TopicHeader title={S.title} lead={S.lead} />
      <ul className="grid gap-3 lg:grid-cols-2">
        <SummaryCard icon={ShieldAlert} tone={groups.doctor.length > 0 ? "attention" : "calm"} title={N.findings} text={findingsText} onOpen={() => onOpen("findings")} />
        <SummaryCard icon={HeartPulse} tone={risks.alarming.length > 0 ? "attention" : "calm"} title={N.risks} text={risks.raised.length > 0 ? S.raised(risks.raised.length) : S.raisedNone} onOpen={() => onOpen("risks")} />
        <SummaryCard icon={Pill} tone={altered.length > 0 ? "attention" : "calm"} title={N.drugs} text={altered.length > 0 ? S.drugs(altered.length) : S.drugsNone} onOpen={() => onOpen("drugs")} />
        {top && <SummaryCard icon={Globe2} tone="info" title={N.ancestry} text={S.ancestry(t.dna.regional.names[top[0]] ?? top[0], t.dna.percent(percent(top[1], 0)))} onOpen={() => onOpen("ancestry")} />}
        {mt && <SummaryCard icon={Dna} tone="info" title={N.lineages} text={S.lineage(mt, y)} onOpen={() => onOpen("lineages")} />}
        {markers > 0 && <SummaryCard icon={Sparkles} tone="calm" title={N.traits} text={S.traits(markers)} onOpen={() => onOpen("traits")} />}
      </ul>
      <p className="rounded-xl bg-warning/[0.05] px-4 py-3 text-[12.5px] leading-5 text-foreground/80 ring-1 ring-inset ring-warning/20">{t.dna.health.disclaimer}</p>
    </div>
  );
}

export function AncestryTopic({ results }: { results: Results }) {
  const A = t.dna.ancestryTopic;
  const { regional, continental } = results;
  const faded = regional.value?.less_reliable.filter((r) => (regional.value?.shares[r] ?? 0) > 0) ?? [];
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.ancestry} lead={A.lead} source={regional.source ?? continental.source} />
      <HowToRead>
        <ul className="list-disc space-y-1.5 pl-5">
          {A.howTo.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </HowToRead>
      <Group title={A.regional} hint={A.regionalHint}>
        {regional.value ? (
          <div className="space-y-3 rounded-xl bg-background/30 p-4 ring-1 ring-inset ring-border/70">
            <ShareBars shares={regional.value.shares} names={t.dna.regional.names} faded={regional.value.less_reliable} />
            {faded.length > 0 && <Text variant="caption">* {t.dna.regional.lessReliable} {faded.map((r) => t.dna.regional.names[r] ?? r).join(", ")}</Text>}
          </div>
        ) : (
          !regional.loading && <Empty />
        )}
      </Group>
      <Group title={A.continental} hint={A.continentalHint}>
        {continental.value ? (
          <div className="rounded-xl bg-background/30 p-4 ring-1 ring-inset ring-border/70">
            <ShareBars shares={continental.value.shares} names={t.dna.continental.names} />
          </div>
        ) : (
          !continental.loading && <Empty />
        )}
      </Group>
    </div>
  );
}

function Fact({ label, value, meaning, trail }: { label: React.ReactNode; value: string | null; meaning: string; trail?: string[] }) {
  return (
    <div className="min-w-0 space-y-2 rounded-xl bg-background/30 px-5 py-4 ring-1 ring-inset ring-border/70">
      <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
      <p className="truncate text-[22px] leading-7 font-semibold tracking-[-0.01em] text-foreground">{value ?? <span className="text-muted-foreground/60">—</span>}</p>
      {trail && trail.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11.5px] leading-4 text-muted-foreground">
          {trail.map((step, i) => (
            <span key={`${step}-${i}`} className="inline-flex items-center gap-1">
              {i > 0 && <span className="text-foreground/25">›</span>}
              <span className={i === trail.length - 1 ? "text-foreground/80" : undefined}>{step}</span>
            </span>
          ))}
        </p>
      )}
      <p className="text-[13px] leading-5 text-foreground/75">{meaning}</p>
    </div>
  );
}

export function LineagesTopic({ results }: { results: Results }) {
  const L = t.dna.lineagesTopic;
  const { mtdna, y, neanderthal, homozygosity: roh } = results;
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.lineages} lead={L.lead} source={mtdna.source ?? y.source} />
      <div className="grid gap-3 md:grid-cols-2">
        <Fact label={<Term label={t.dna.lineages.maternal} explain={t.dna.terms.haplogroup} />} value={mtdna.value?.haplogroup ?? null} meaning={L.mtMeaning} />
        <Fact label={<Term label={t.dna.lineages.paternal} explain={t.dna.terms.haplogroup} />} value={y.value?.haplogroup ?? null} trail={trailOf(y.value?.lineage)} meaning={y.value ? L.yMeaning : L.yFemale} />
        <Fact
          label={t.dna.lineages.neanderthal}
          value={neanderthal.value ? t.dna.lineages.neanderthalValue(formatDecimal(Math.round(neanderthal.value.percent * 100) / 100), formatDecimal(Math.round(neanderthal.value.standard_error * 100) / 100)) : null}
          meaning={t.dna.lineages.neanderthalNote}
        />
        <Fact
          label={t.dna.lineages.homozygosity}
          value={roh.value ? t.dna.lineages.homozygosityValue(formatDecimal(Math.round(roh.value.total_mb * 10) / 10), roh.value.runs.length) : null}
          meaning={t.dna.lineages.homozygosityNote}
        />
      </div>
    </div>
  );
}
