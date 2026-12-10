import { useMemo } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { DrugGene, DrugGuidance, Marker, PolygenicScore } from "@/lib/api";
import { t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { BandMeter, capitalize, markerLabel, markerText, StrengthMark, traitName } from "./shared";
import { Calm, Group, Highlights, HowToRead, Insight, ShowAll, Term, TopicHeader } from "./topic";
import { alteredGenes, guidanceFor, phenotypesOf, scoreGroups } from "./insights";
import { MarkerList } from "./traits-lists";
import { AnnotationList, GeneList, GuidanceList } from "./drugs-lists";
import { ScoresList } from "./scores-list";
import { readMarkers, traitScores, type Results } from "./use-results";

function MarkerCard({ marker }: { marker: Marker }) {
  return (
    <Insight tone="calm" title={markerLabel(marker.label)} meta={[marker.gene, marker.rsid, markerText(marker.note)].filter(Boolean).join(" · ")} aside={<span className="rounded-md bg-accent px-2 py-1 font-mono text-[12.5px] text-foreground/90 ring-1 ring-inset ring-border/70">{marker.genotype}</span>}>
      {markerText(marker.interpretation)}
    </Insight>
  );
}

function MeasureCard({ score }: { score: PolygenicScore }) {
  return (
    <Insight tone="calm" title={traitName(score.trait)} meta={t.dna.categories[score.category] ?? score.category} aside={<StrengthMark strength={score.strength} />}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <BandMeter band={score.band} />
        <span className="text-[13px] text-foreground/80">{t.dna.bandMeaning[score.band]}</span>
      </div>
    </Insight>
  );
}

export function TraitsTopic({ results }: { results: Results }) {
  const T = t.dna.traitsTopic;
  const markers = useMemo(() => readMarkers(results), [results]);
  const traitMarkers = useMemo(() => markers.filter((m) => m.category === "trait" && m.interpretation), [markers]);
  const measured = useMemo(() => traitScores(results), [results]);
  const strong = useMemo(() => scoreGroups(measured).strong, [measured]);
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.traits} lead={T.lead} source={results.markers.source ?? results.scores.source} />
      <Group title={T.markers} hint={T.markersHint} count={traitMarkers.length}>
        <Highlights items={traitMarkers} more={t.dna.topic.more} render={(m) => <MarkerCard key={`${m.rsid}-${m.label}`} marker={m} />} />
        {markers.length > 0 && (
          <ShowAll label={T.allMarkers(markers.length)}>
            <MarkerList markers={markers} />
          </ShowAll>
        )}
      </Group>
      <Group title={T.measured} hint={T.measuredHint} count={strong.length}>
        <Highlights items={strong} more={t.dna.topic.more} render={(s) => <MeasureCard key={s.pgs_id} score={s} />} />
        {measured.length > 0 && (
          <ShowAll label={T.allScores(measured.length)}>
            <ScoresList scores={measured} />
          </ShowAll>
        )}
      </Group>
    </div>
  );
}

function phenotypeMeaning(gene: DrugGene): string {
  const list = phenotypesOf(gene);
  if (list.length !== 1) return t.dna.drugs.uncertain(list.join(", "));
  return t.dna.drugsTopic.phenotypes[list[0]] ?? list[0];
}

function GuidanceLine({ item }: { item: DrugGuidance }) {
  return (
    <li className="space-y-1 rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13.5px] font-semibold text-foreground">{capitalize(item.drug)}</span>
        <Badge variant="outline">{item.source.replace(/ (Guideline|Label) Annotation$| PGx Association$/, "")}</Badge>
        {item.url && (
          <button type="button" className="ml-auto inline-flex cursor-pointer items-center gap-1 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void openExternal(item.url)}>
            {t.dna.drugs.open} <ExternalLink className="size-3" />
          </button>
        )}
      </div>
      <p className="text-[13px] leading-5 text-foreground/85">{item.recommendation}</p>
    </li>
  );
}

function GeneCard({ gene, guidance }: { gene: DrugGene; guidance: DrugGuidance[] }) {
  const options = gene.diplotype.split(" OR ").map((d) => d.trim()).filter(Boolean);
  return (
    <Insight
      tone="attention"
      title={gene.gene}
      meta={
        <span className="flex flex-wrap items-center gap-x-2">
          <Term label={options[0] ?? "—"} explain={t.dna.terms.diplotype} />
          {options.length > 1 && <span>{t.dna.drugs.alternatives(options.length - 1)}</span>}
        </span>
      }
      action={
        guidance.length > 0 && (
          <ShowAll label={t.dna.drugsTopic.related(guidance.length)}>
            <ul className="space-y-2">
              {guidance.map((g, i) => (
                <GuidanceLine key={`${g.drug}-${g.source}-${i}`} item={g} />
              ))}
            </ul>
          </ShowAll>
        )
      }
    >
      <p>{phenotypeMeaning(gene)}</p>
      {gene.missing_positions && (
        <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-warning">
          <AlertTriangle className="size-3.5" /> {t.dna.drugs.missing}
        </p>
      )}
    </Insight>
  );
}

export function DrugsTopic({ results }: { results: Results }) {
  const D = t.dna.drugsTopic;
  const value = results.drugs.value;
  const altered = useMemo(() => alteredGenes(value?.genes ?? []), [value]);
  const usable = useMemo(() => (value?.guidance ?? []).filter((g) => g.recommendation), [value]);
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.drugs} lead={D.lead} source={results.drugs.source} />
      <p className="rounded-xl bg-warning/[0.05] px-4 py-3 text-[12.5px] leading-5 text-foreground/80 ring-1 ring-inset ring-warning/20">{t.dna.drugs.disclaimer}</p>
      <HowToRead>
        <ul className="list-disc space-y-1.5 pl-5">
          {D.howTo.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </HowToRead>
      {value && (
        <>
          <Group title={D.altered} hint={D.alteredHint} count={altered.length}>
            {altered.length === 0 ? <Calm>{D.none}</Calm> : <Highlights items={altered} more={t.dna.topic.more} render={(g) => <GeneCard key={g.gene} gene={g} guidance={guidanceFor(value.guidance, [g])} />} />}
          </Group>
          <div className="space-y-3">
            <ShowAll label={D.allGenes(value.genes.length)}>
              <GeneList genes={value.genes} />
            </ShowAll>
            <ShowAll label={D.allGuidance(usable.length)}>
              <GuidanceList items={value.guidance} />
            </ShowAll>
            <ShowAll label={D.allAnnotations(value.annotations.length)}>
              <AnnotationList items={value.annotations} />
            </ShowAll>
          </div>
        </>
      )}
    </div>
  );
}
