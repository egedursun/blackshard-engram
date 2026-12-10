import type { ContinentalAncestry, Haplogroup, Homozygosity, Neanderthal, RegionalAncestry } from "@/lib/api";
import { formatDecimal } from "@/lib/format";
import { t } from "@/i18n";
import { Text } from "@/components/ui/typography";
import { Empty, Panel, ShareBars, SourceLine, useSection } from "./shared";

function Fact({ label, value, note, trail }: { label: string; value: string | null; note?: string; trail?: string[] }) {
  return (
    <div className="min-w-0 space-y-2 rounded-2xl bg-background/30 px-5 py-4 ring-1 ring-inset ring-border/70">
      <Text variant="label">{label}</Text>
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
      {note && <Text variant="caption">{note}</Text>}
    </div>
  );
}

function trailOf(lineage: string[] | undefined): string[] {
  if (!lineage || lineage.length === 0) return [];
  const steps = lineage.filter(Boolean);
  return steps.length > 6 ? [steps[0], "…", ...steps.slice(-4)] : steps;
}

export function OverviewTab({ revision }: { revision: number }) {
  const continental = useSection<ContinentalAncestry>("continental_ancestry", revision);
  const regional = useSection<RegionalAncestry>("regional_ancestry", revision);
  const mtdna = useSection<Haplogroup>("mtdna", revision);
  const y = useSection<Haplogroup>("y", revision);
  const neanderthal = useSection<Neanderthal>("neanderthal", revision);
  const roh = useSection<Homozygosity>("homozygosity", revision);

  return (
    <div className="space-y-10">
      <div className="grid gap-10 lg:grid-cols-2">
        <Panel title={t.dna.regional.title} description={t.dna.regional.description}>
          {regional.value ? (
            <div className="space-y-3">
              <ShareBars shares={regional.value.shares} names={t.dna.regional.names} faded={regional.value.less_reliable} />
              {regional.value.less_reliable.some((r) => (regional.value?.shares[r] ?? 0) > 0) && (
                <Text variant="caption">* {t.dna.regional.lessReliable} {regional.value.less_reliable.filter((r) => (regional.value?.shares[r] ?? 0) > 0).map((r) => t.dna.regional.names[r] ?? r).join(", ")}</Text>
              )}
              <SourceLine source={regional.source} />
            </div>
          ) : (
            !regional.loading && <Empty />
          )}
        </Panel>
        <Panel title={t.dna.continental.title} description={t.dna.continental.description}>
          {continental.value ? (
            <div className="space-y-3">
              <ShareBars shares={continental.value.shares} names={t.dna.continental.names} />
              <SourceLine source={continental.source} />
            </div>
          ) : (
            !continental.loading && <Empty />
          )}
        </Panel>
      </div>

      <Panel title={t.dna.lineages.title}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Fact label={t.dna.lineages.maternal} value={mtdna.value?.haplogroup ?? null} />
          <Fact label={t.dna.lineages.paternal} value={y.value?.haplogroup ?? null} trail={trailOf(y.value?.lineage)} note={!y.loading && !y.value ? t.dna.lineages.noY : undefined} />
          <Fact
            label={t.dna.lineages.neanderthal}
            value={neanderthal.value ? t.dna.lineages.neanderthalValue(formatDecimal(Math.round(neanderthal.value.percent * 100) / 100), formatDecimal(Math.round(neanderthal.value.standard_error * 100) / 100)) : null}
            note={t.dna.lineages.neanderthalNote}
          />
          <Fact
            label={t.dna.lineages.homozygosity}
            value={roh.value ? t.dna.lineages.homozygosityValue(formatDecimal(Math.round(roh.value.total_mb * 10) / 10), roh.value.runs.length) : null}
            note={t.dna.lineages.homozygosityNote}
          />
        </div>
      </Panel>
    </div>
  );
}
