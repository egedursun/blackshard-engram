import { ExternalLink, Pill as PillIcon } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { ClinvarFinding, DrugAnnotation, DrugGene, DrugGuidance, Marker, NotableVariant, PolygenicScore } from "@/lib/api";
import { t } from "@/i18n";
import { Tip } from "@/components/ui/tip";
import { BandMeter, capitalize, markerLabel, markerText, StrengthMark, traitName } from "./shared";
import { Genotype, InfoTip, Insight, Pill, Times, type Tone } from "./topic";
import { phenotypesOf, xLinked } from "./insights";

function Stars({ finding }: { finding: ClinvarFinding }) {
  return (
    <span className="inline-flex items-center gap-1" title={t.dna.terms.stars}>
      <span className="tracking-[-0.1em]" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={n <= finding.stars ? "text-brand-lavender" : "text-foreground/15"}>
            ★
          </span>
        ))}
      </span>
      <span>{t.dna.health.evidence[finding.evidence]}</span>
    </span>
  );
}

function Status({ finding }: { finding: ClinvarFinding }) {
  const F = t.dna.findingsTopic;
  if (finding.chip_caution) return <Pill title={F.meaningCaution}>{t.dna.health.cautionShort}</Pill>;
  if (finding.also_dominant) return <Pill tone="pink" title={F.meaningDominant}>{F.dominantShort}</Pill>;
  if (!finding.carrier) return <Pill tone="pink" title={F.meaningTwoCopies}>{F.twoCopiesShort}</Pill>;
  return (
    <Pill tone="cyan" title={xLinked(finding) ? F.meaningCarrierX : F.meaningCarrier}>
      {xLinked(finding) ? F.carrierXShort : t.dna.health.carrier}
    </Pill>
  );
}

function Conditions({ list }: { list: string[] }) {
  if (list.length === 0) return null;
  const rest = list.length - 1;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="truncate text-[13px] font-normal text-foreground/70">{list[0]}</span>
      {rest > 0 && (
        <Tip content={list.join(" · ")} align="start">
          <span tabIndex={0} className="shrink-0 cursor-help rounded-md bg-accent px-1.5 py-px text-[11px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
            +{rest}
          </span>
        </Tip>
      )}
    </span>
  );
}

export function findingTone(f: ClinvarFinding): Tone {
  if (f.chip_caution) return "calm";
  return f.carrier && !f.also_dominant ? "info" : "attention";
}

export function FindingRow({ finding }: { finding: ClinvarFinding }) {
  return (
    <Insight
      tone={findingTone(finding)}
      title={
        <span className="flex min-w-0 items-baseline gap-2.5">
          <span className="shrink-0">{finding.gene}</span>
          <Conditions list={finding.conditions} />
        </span>
      }
      meta={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono">{finding.variant}</span>
          <span>{finding.significance}</span>
          <Stars finding={finding} />
          <button type="button" aria-label={t.dna.topic.openClinvar} title={t.dna.topic.openClinvar} className="inline-flex cursor-pointer items-center outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void openExternal(`https://www.ncbi.nlm.nih.gov/clinvar/variation/${finding.clinvar_id}/`)}>
            <ExternalLink className="size-3" />
          </button>
        </span>
      }
      aside={
        <>
          <Genotype value={finding.genotype} copies={finding.copies} />
          <Status finding={finding} />
        </>
      }
    />
  );
}

export function VariantRow({ variant }: { variant: NotableVariant }) {
  return (
    <Insight
      tone={variant.copies === 2 && variant.strength === "strong" ? "attention" : "calm"}
      title={traitName(variant.trait)}
      meta={[variant.gene || null, variant.variant].filter(Boolean).join(" · ")}
      aside={
        <>
          <Genotype value={variant.genotype} copies={variant.copies} />
          <Times value={variant.odds_ratio} />
        </>
      }
    />
  );
}

export function ScoreRow({ score }: { score: PolygenicScore }) {
  const raised = score.band === "high" || score.band === "very_high";
  const lowered = score.band === "low" || score.band === "very_low";
  return (
    <Insight
      tone={raised && score.strength === "strong" ? "attention" : lowered ? "good" : "calm"}
      title={traitName(score.trait)}
      meta={t.dna.categories[score.category] ?? score.category}
      aside={
        <>
          <span className="inline-flex items-center gap-1">
            <BandMeter band={score.band} />
            <InfoTip text={t.dna.bandMeaning[score.band]} />
          </span>
          <span className="w-24">
            <StrengthMark strength={score.strength} />
          </span>
        </>
      }
    />
  );
}

export function MarkerRow({ marker }: { marker: Marker }) {
  return (
    <Insight
      tone="calm"
      title={markerLabel(marker.label)}
      meta={[marker.gene, marker.rsid].filter(Boolean).join(" · ")}
      aside={
        <>
          {marker.note && <InfoTip text={markerText(marker.note) ?? ""} />}
          <Genotype value={marker.genotype} />
        </>
      }
    >
      {markerText(marker.interpretation)}
    </Insight>
  );
}

export function GuidanceLine({ item }: { item: DrugGuidance }) {
  return (
    <li className="flex items-start gap-3 rounded-lg bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/60">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-brand-violet/14 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
        <PillIcon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold text-foreground">{capitalize(item.drug)}</span>
          <Pill>{item.source.replace(/ (Guideline|Label) Annotation$| PGx Association$/, "")}</Pill>
          {item.url && (
            <button type="button" aria-label={t.dna.drugs.open} title={t.dna.drugs.open} className="ml-auto cursor-pointer text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void openExternal(item.url)}>
              <ExternalLink className="size-3.5" />
            </button>
          )}
        </div>
        <p className="text-[12.5px] leading-5 text-foreground/80">{item.recommendation}</p>
      </div>
    </li>
  );
}

function listOf(text: string): string {
  return text.split(";").map((x) => x.trim()).filter(Boolean).join(", ");
}

export function GeneRow({ gene }: { gene: DrugGene }) {
  const options = gene.diplotype.split(" OR ").map((d) => d.trim()).filter(Boolean);
  const list = phenotypesOf(gene);
  const long = list.length === 1 ? (t.dna.drugsTopic.phenotypes[list[0]] ?? list[0]) : list.length > 1 ? t.dna.drugs.uncertain(list.join(", ")) : "";
  const short = list.length === 1 ? long.split(":")[0] : list.length > 1 ? t.dna.drugsTopic.uncertainShort : "—";
  return (
    <Insight
      tone="calm"
      title={
        <span className="flex items-center gap-2.5">
          {gene.gene}
          <span className="text-[13px] font-normal text-foreground/70">{short}</span>
          {long && <InfoTip text={long} />}
        </span>
      }
      meta={options.length > 1 ? t.dna.drugs.alternatives(options.length - 1) : gene.missing_positions ? t.dna.drugs.missing : undefined}
      aside={<Genotype value={options[0] ?? "—"} />}
    />
  );
}

function levelTone(level: string): "violet" | "cyan" | "neutral" {
  return level.startsWith("1") ? "violet" : level.startsWith("2") ? "cyan" : "neutral";
}

export function AnnotationRow({ item }: { item: DrugAnnotation }) {
  return (
    <Insight
      tone="calm"
      title={capitalize(listOf(item.drugs))}
      meta={[listOf(item.gene), item.variant.length > 40 ? null : item.variant, listOf(item.phenotypes)].filter(Boolean).join(" · ")}
      aside={
        <>
          <Genotype value={item.genotype} />
          <Pill tone={levelTone(item.level)} title={t.dna.terms.level}>
            {t.dna.drugs.level(item.level)}
          </Pill>
          <Pill>{item.category}</Pill>
        </>
      }
    >
      {item.text}
    </Insight>
  );
}
