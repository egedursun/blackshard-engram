import { useMemo, type ReactNode } from "react";
import { ChevronRight, Globe2, HeartPulse, Network, Pill, ShieldAlert, Sparkles, type LucideIcon } from "lucide-react";

import { formatDecimal, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Text } from "@/components/ui/typography";
import { capitalize, Empty, markerText, percent, ShareBars, traitName } from "./shared";
import { Group, HowToRead, InfoTip, Lines, Notice, TopicHeader } from "./topic";
import { alteredGenes, clinvarGroups, drugsFor, guidanceFor, maternalMeaning, paternalMeaning, scoreGroups } from "./insights";
import { diseaseScores, readMarkers, stateOf, traitScores, type Results, type SectionState } from "./use-results";
import type { TopicKey } from "./nav";
import { PanelSkeleton, ValueSkeleton } from "@/components/ui/skeleton";

type Glow = "pink" | "violet" | "cyan";

const GLOW: Record<Glow, { ring: string; tile: string; blob: string; value: string }> = {
  pink: { ring: "ring-brand-pink/30 hover:ring-brand-pink/55", tile: "bg-brand-pink/14 text-brand-pink ring-brand-pink/35", blob: "bg-brand-pink/25", value: "text-brand-pink" },
  violet: { ring: "ring-brand-violet/25 hover:ring-brand-violet/50", tile: "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35", blob: "bg-brand-violet/25", value: "text-foreground" },
  cyan: { ring: "ring-brand-cyan/20 hover:ring-brand-cyan/45", tile: "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/30", blob: "bg-brand-cyan/20", value: "text-foreground" },
};

interface Stat {
  value: string;
  label: string;
}

function SummaryCard({ icon: Icon, glow, title, stats, children, onOpen, state = "ready" }: { icon: LucideIcon; glow: Glow; title: string; stats: Stat[]; children?: ReactNode; onOpen: () => void; state?: SectionState }) {
  const g = GLOW[state === "ready" ? glow : "violet"];
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn("group relative flex h-full w-full cursor-pointer flex-col gap-4 overflow-hidden rounded-2xl bg-card/60 p-5 text-left ring-1 ring-inset outline-none transition-all focus-visible:ring-2 focus-visible:ring-ring", g.ring)}
      >
        <span className={cn("pointer-events-none absolute -top-16 -right-16 size-44 rounded-full opacity-60 blur-3xl transition-opacity group-hover:opacity-90", g.blob)} aria-hidden="true" />
        <span className="relative flex items-center gap-3">
          <span className={cn("grid size-9 place-items-center rounded-xl ring-1 ring-inset", g.tile)}>
            <Icon className="size-[18px]" />
          </span>
          <span className="flex-1 text-[13px] font-medium text-foreground/85">{title}</span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" aria-hidden="true" />
        </span>
        <span className="relative flex flex-wrap items-end gap-x-7 gap-y-3">
          {stats.map((s, i) => (
            <span key={s.label} className="min-w-0">
              <span className={cn("block text-[28px] leading-8 font-semibold tracking-[-0.02em] tabular-nums", state === "error" ? "text-destructive/80" : i === 0 ? g.value : "text-foreground/85")}>
                {state === "loading" ? <ValueSkeleton className="h-6 w-12" /> : state === "error" ? "—" : s.value}
              </span>
              <span className="mt-1 block text-[12px] leading-4 text-muted-foreground">{s.label}</span>
            </span>
          ))}
        </span>
        {state === "error" ? (
          <span className="relative block text-[12.5px] text-destructive/80">{t.ui.loadError.valueUnknown}</span>
        ) : state === "loading" ? (
          <span className="relative block">
            <PanelSkeleton lines={2} />
          </span>
        ) : (
          children && <span className="relative block">{children}</span>
        )}
      </button>
    </li>
  );
}

function MiniShares({ shares, names }: { shares: [string, number][]; names: Record<string, string> }) {
  const colors = ["bg-brand-violet", "bg-brand-cyan", "bg-brand-pink", "bg-brand-lavender"];
  return (
    <span className="block space-y-2">
      <span className="flex h-2 overflow-hidden rounded-full bg-foreground/[0.07]">
        {shares.map(([k, v], i) => (
          <span key={k} className={colors[i]} style={{ width: `${v * 100}%` }} />
        ))}
      </span>
      <span className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
        {shares.map(([k, v], i) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", colors[i])} />
            {names[k] ?? k} <span className="tabular-nums text-foreground/70">{t.dna.percent(percent(v, 0))}</span>
          </span>
        ))}
      </span>
    </span>
  );
}

function Tags({ items, tone }: { items: { label: string; tone?: Glow }[]; tone?: Glow }) {
  const cls: Record<Glow, string> = {
    pink: "bg-brand-pink/12 text-brand-pink ring-brand-pink/30",
    violet: "bg-brand-violet/14 text-brand-lavender ring-brand-violet/30",
    cyan: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30",
  };
  return (
    <span className="flex flex-wrap gap-1.5">
      {items.map((it) => (
        <span key={it.label} className={cn("rounded-md px-1.5 py-0.5 text-[11.5px] font-medium ring-1 ring-inset", cls[it.tone ?? tone ?? "violet"])}>
          {it.label}
        </span>
      ))}
    </span>
  );
}

function Line({ children }: { children: ReactNode }) {
  return <span className="block text-[12.5px] leading-5 text-foreground/75">{children}</span>;
}

const MAX_TAGS = 6;

function capped(items: string[]): string[] {
  return items.length > MAX_TAGS ? [...items.slice(0, MAX_TAGS), `+${items.length - MAX_TAGS}`] : items;
}

export function SummaryTopic({ results, onOpen }: { results: Results; onOpen: (topic: TopicKey) => void }) {
  const S = t.dna.summary;
  const N = t.dna.nav;
  const regional = results.regional.value;
  const shares = useMemo(() => (regional ? Object.entries(regional.shares).sort((a, b) => b[1] - a[1]).slice(0, 3) : []), [regional]);
  const groups = useMemo(() => clinvarGroups(results.clinvar.value ?? []), [results.clinvar.value]);
  const risks = useMemo(() => scoreGroups(diseaseScores(results)), [results]);
  const measured = useMemo(() => scoreGroups(traitScores(results)).strong.length, [results]);
  const drugs = results.drugs.value;
  const genes = useMemo(() => drugs?.genes ?? [], [drugs]);
  const altered = useMemo(() => alteredGenes(genes), [genes]);
  const advice = useMemo(() => guidanceFor(drugs?.guidance ?? [], altered), [drugs, altered]);
  const medicines = useMemo(() => drugsFor(advice), [advice]);
  const traitMarkers = readMarkers(results).filter((m) => m.category === "trait" && m.interpretation);
  const mt = results.mtdna.value?.haplogroup ?? null;
  const y = results.y.value?.haplogroup ?? null;
  const mtLine = maternalMeaning(mt, t.dna.haplogroups.mt);
  const yLine = paternalMeaning(results.y.value?.lineage, y, t.dna.haplogroups.y);
  const findingTags = [...groups.doctor.map((f) => ({ label: f.gene, tone: "pink" as Glow })), ...groups.carrier.map((f) => ({ label: f.gene, tone: "cyan" as Glow }))];

  return (
    <div className="space-y-7">
      <TopicHeader title={S.title} lead={S.lead} />
      <ul className="grid gap-3 lg:grid-cols-2">
        <SummaryCard
          icon={ShieldAlert}
          glow={groups.doctor.length > 0 ? "pink" : "cyan"}
          title={N.findings}
          state={stateOf(results, ["clinvar"])}
          stats={[
            { value: formatInteger(groups.doctor.length), label: S.statDoctor },
            { value: formatInteger(groups.carrier.length), label: S.statCarrier },
          ]}
          onOpen={() => onOpen("findings")}
        >
          {findingTags.length > 0 ? (
            <span className="block space-y-1.5">
              {groups.doctor.length > 0 && (
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] text-muted-foreground">{S.statDoctor}:</span>
                  <Tags items={groups.doctor.map((f) => ({ label: f.gene, tone: "pink" as Glow }))} />
                </span>
              )}
              {groups.carrier.length > 0 && (
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] text-muted-foreground">{S.statCarrier}:</span>
                  <Tags items={groups.carrier.map((f) => ({ label: f.gene, tone: "cyan" as Glow }))} />
                </span>
              )}
            </span>
          ) : (
            <Line>{S.lineFindingsNone}</Line>
          )}
        </SummaryCard>
        <SummaryCard
          icon={HeartPulse}
          glow={risks.alarming.length > 0 ? "pink" : "violet"}
          title={N.risks}
          state={stateOf(results, ["scores"])}
          stats={[
            { value: formatInteger(risks.alarming.length), label: S.statAlarming },
            { value: formatInteger(risks.raised.length), label: S.statRaised },
          ]}
          onOpen={() => onOpen("risks")}
        >
          {risks.raised.length > 0 ? (
            <span className="block space-y-2">
              <Line>{S.lineRisksTop}</Line>
              <Tags items={risks.raised.slice(0, 4).map((r) => ({ label: traitName(r.trait), tone: r.strength === "strong" && r.band === "very_high" ? "pink" : "violet" }))} />
            </span>
          ) : (
            <Line>{S.lineRisksNone}</Line>
          )}
        </SummaryCard>
        <SummaryCard
          icon={Pill}
          glow={altered.length > 0 ? "pink" : "cyan"}
          title={N.drugs}
          state={stateOf(results, ["drugs"])}
          stats={[
            { value: `${formatInteger(altered.length)}/${formatInteger(genes.length)}`, label: S.statAltered },
            { value: formatInteger(medicines.length), label: S.statMedicines },
          ]}
          onOpen={() => onOpen("drugs")}
        >
          {medicines.length > 0 ? (
            <span className="block space-y-2">
              <Line>{S.lineDrugs}</Line>
              <Tags items={capped(medicines.map(capitalize)).map((label) => ({ label }))} tone="pink" />
            </span>
          ) : (
            <Line>{S.lineDrugsNone}</Line>
          )}
        </SummaryCard>
        <SummaryCard
          icon={Network}
          glow="violet"
          title={N.lineages}
          state={stateOf(results, ["mtdna", "y"])}
          stats={[{ value: mt ?? "—", label: S.statMaternal }, ...(y ? [{ value: y, label: S.statPaternal }] : [])]}
          onOpen={() => onOpen("lineages")}
        >
          <span className="block space-y-1">
            {mtLine && <Line>{mtLine}</Line>}
            {yLine && <Line>{yLine}</Line>}
          </span>
        </SummaryCard>
        {(shares.length > 0 || stateOf(results, ["regional"]) !== "ready") && (
          <SummaryCard icon={Globe2} glow="violet" title={N.ancestry} state={stateOf(results, ["regional"])} stats={shares.length > 0 ? [{ value: t.dna.percent(percent(shares[0][1], 0)), label: t.dna.regional.names[shares[0][0]] ?? shares[0][0] }] : [{ value: "—", label: N.ancestry }]} onOpen={() => onOpen("ancestry")}>
            <MiniShares shares={shares} names={t.dna.regional.names} />
          </SummaryCard>
        )}
        <SummaryCard
          icon={Sparkles}
          glow="cyan"
          title={N.traits}
          state={stateOf(results, ["markers", "scores"])}
          stats={[
            { value: formatInteger(traitMarkers.length), label: S.statMarkers },
            { value: formatInteger(measured), label: S.statMeasured },
          ]}
          onOpen={() => onOpen("traits")}
        >
          {traitMarkers.length > 0 && (
            <span className="block space-y-2">
              <Line>{S.lineTraits}</Line>
              <Tags items={traitMarkers.slice(0, 4).map((m) => ({ label: markerText(m.interpretation) ?? "" }))} tone="cyan" />
            </span>
          )}
        </SummaryCard>
      </ul>
      <Notice>{t.dna.health.disclaimer}</Notice>
    </div>
  );
}

export function AncestryTopic({ results }: { results: Results }) {
  const A = t.dna.ancestryTopic;
  const { regional, continental } = results;
  const faded = regional.value?.less_reliable.filter((r) => (regional.value?.shares[r] ?? 0) > 0) ?? [];
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.ancestry} lead={A.lead} source={regional.source ?? continental.source} />
      <HowToRead>
        <Lines lines={A.howTo} />
      </HowToRead>
      <Group title={A.regional} hint={A.regionalHint}>
        {regional.value ? (
          <div className="space-y-3 rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
            <ShareBars shares={regional.value.shares} names={t.dna.regional.names} faded={regional.value.less_reliable} />
            {faded.length > 0 && <Text variant="caption">* {t.dna.regional.lessReliable} {faded.map((r) => t.dna.regional.names[r] ?? r).join(", ")}</Text>}
          </div>
        ) : (
          !regional.loading && <Empty />
        )}
      </Group>
      <Group title={A.continental} hint={A.continentalHint}>
        {continental.value ? (
          <div className="rounded-2xl bg-card/50 p-5 ring-1 ring-inset ring-border/70">
            <ShareBars shares={continental.value.shares} names={t.dna.continental.names} />
          </div>
        ) : (
          !continental.loading && <Empty />
        )}
      </Group>
    </div>
  );
}

function LineageCard({ glow, label, explain, value, children }: { glow: Glow; label: string; explain: string; value: ReactNode; children?: ReactNode }) {
  const g = GLOW[glow];
  return (
    <div className="relative overflow-hidden rounded-2xl bg-card/60 p-5 ring-1 ring-inset ring-border/70">
      <span className={cn("pointer-events-none absolute -top-20 -right-20 size-48 rounded-full opacity-40 blur-3xl", g.blob)} aria-hidden="true" />
      <div className="relative space-y-3">
        <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground">
          {label}
          <InfoTip text={explain} />
        </p>
        <div className="text-[30px] leading-9 font-semibold tracking-[-0.02em] text-foreground">{value}</div>
        {children}
      </div>
    </div>
  );
}

function Path({ steps }: { steps: string[] }) {
  const shown = steps.slice(-4);
  return (
    <ol className="flex items-center overflow-hidden whitespace-nowrap">
      {shown.map((step, i) => {
        const last = i === shown.length - 1;
        return (
          <li key={`${step}-${i}`} className="flex shrink-0 items-center">
            {i > 0 && <span className="h-px w-3 bg-gradient-to-r from-brand-violet/30 to-brand-cyan/50" aria-hidden="true" />}
            <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[11px]", last ? "bg-brand-cyan/15 text-brand-cyan ring-1 ring-inset ring-brand-cyan/35" : "bg-accent text-foreground/70")}>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

type Verdict = { text: string; tone: Glow };

function Range({ value, max, from, to, format, verdict }: { value: number; max: number; from: number; to: number; format: (v: number) => string; verdict: Verdict }) {
  const at = (v: number) => Math.min(100, Math.max(0, (v / max) * 100));
  const ticks = [0, from, to, max].filter((v, i, a) => a.indexOf(v) === i);
  const tone = { pink: "text-brand-pink", violet: "text-brand-lavender", cyan: "text-brand-cyan" }[verdict.tone];
  return (
    <div className="space-y-2.5">
      <div className="relative pt-4">
        <span className="absolute top-0 -translate-x-1/2 text-[10.5px] font-medium tracking-wide text-brand-lavender/80" style={{ left: `${(at(from) + at(to)) / 2}%` }}>
          {t.dna.range.typical}
        </span>
        <div className="relative h-2 rounded-full bg-foreground/[0.07]">
          <span className="absolute inset-y-0 rounded-full bg-brand-violet/35 ring-1 ring-inset ring-brand-violet/40" style={{ left: `${at(from)}%`, width: `${at(to) - at(from)}%` }} />
          <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-cyan shadow-[0_0_12px_2px_color-mix(in_oklab,var(--brand-cyan)_55%,transparent)] ring-2 ring-background" style={{ left: `${at(value)}%` }} />
        </div>
        <div className="relative mt-1 h-3.5">
          {ticks.map((v) => (
            <span key={v} className="absolute -translate-x-1/2 text-[10.5px] whitespace-nowrap tabular-nums text-muted-foreground first:translate-x-0 last:-translate-x-full" style={{ left: `${at(v)}%` }}>
              {format(v)}
            </span>
          ))}
        </div>
      </div>
      <p className={cn("text-[12.5px] font-medium", tone)}>{verdict.text}</p>
    </div>
  );
}

function neanderthalVerdict(p: number): Verdict {
  if (p < 1.5) return { text: t.dna.range.below, tone: "violet" };
  if (p > 2.5) return { text: t.dna.range.above, tone: "violet" };
  return { text: t.dna.range.inside, tone: "cyan" };
}

function rohVerdict(mb: number): Verdict {
  if (mb < 50) return { text: t.dna.range.rohNormal, tone: "cyan" };
  if (mb < 100) return { text: t.dna.range.rohRaised, tone: "violet" };
  return { text: t.dna.range.rohHigh, tone: "pink" };
}

export function LineagesTopic({ results }: { results: Results }) {
  const L = t.dna.lineagesTopic;
  const { mtdna, y, neanderthal, homozygosity: roh } = results;
  const lineage = (y.value?.lineage ?? []).filter(Boolean);
  const mtLine = maternalMeaning(mtdna.value?.haplogroup, t.dna.haplogroups.mt);
  const yLine = paternalMeaning(y.value?.lineage, y.value?.haplogroup, t.dna.haplogroups.y);
  const pct = (v: number) => t.dna.percent(formatDecimal(v));
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.lineages} lead={L.lead} source={mtdna.source ?? y.source} />
      <div className="grid gap-3 md:grid-cols-2">
        <LineageCard glow="pink" label={t.dna.lineages.maternal} explain={L.mtMeaning} value={<span className="brand-text">{mtdna.value?.haplogroup ?? "—"}</span>}>
          <p className="text-[13px] leading-5 text-foreground/80">{mtLine ?? L.mtCaption}</p>
        </LineageCard>
        <LineageCard glow="cyan" label={t.dna.lineages.paternal} explain={y.value ? L.yMeaning : L.yFemale} value={y.value ? <span className="brand-text">{y.value.haplogroup}</span> : <span className="text-muted-foreground/50">—</span>}>
          {y.value ? (
            <div className="space-y-2.5">
              <Path steps={lineage} />
              {yLine && <p className="text-[13px] leading-5 text-foreground/80">{yLine}</p>}
            </div>
          ) : (
            <p className="text-[13px] leading-5 text-muted-foreground">{L.yFemaleShort}</p>
          )}
        </LineageCard>
        <LineageCard glow="violet" label={t.dna.lineages.neanderthal} explain={t.dna.lineages.neanderthalNote} value={neanderthal.value ? t.dna.lineages.neanderthalValue(formatDecimal(Math.round(neanderthal.value.percent * 10) / 10), formatDecimal(Math.round(neanderthal.value.standard_error * 10) / 10)) : "—"}>
          {neanderthal.value && <Range value={neanderthal.value.percent} max={4} from={1.5} to={2.5} format={pct} verdict={neanderthalVerdict(neanderthal.value.percent)} />}
        </LineageCard>
        <LineageCard glow="violet" label={t.dna.lineages.homozygosity} explain={t.dna.lineages.homozygosityNote} value={roh.value ? t.dna.lineages.homozygosityValue(formatDecimal(Math.round(roh.value.total_mb * 10) / 10), roh.value.runs.length) : "—"}>
          {roh.value && <Range value={roh.value.total_mb} max={Math.max(150, Math.ceil(roh.value.total_mb / 50) * 50 + 50)} from={0} to={50} format={(v) => `${formatInteger(v)} Mb`} verdict={rohVerdict(roh.value.total_mb)} />}
        </LineageCard>
      </div>
    </div>
  );
}
