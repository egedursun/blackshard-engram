import { useMemo } from "react";
import { AlertTriangle, Pill as PillIcon } from "lucide-react";

import type { DrugGene, DrugGuidance } from "@/lib/api";
import { t } from "@/i18n";
import { Calm, Genotype, Group, Highlights, HowToRead, InfoTip, Insight, Lines, Notice, ShowAll, TopicHeader } from "./topic";
import { alteredGenes, guidanceFor, phenotypesOf, scoreGroups } from "./insights";
import { MarkerList } from "./traits-lists";
import { AnnotationList, GeneList, GuidanceList } from "./drugs-lists";
import { ScoresList } from "./scores-list";
import { GuidanceLine, MarkerRow, ScoreRow } from "./rows";
import { readMarkers, traitScores, type Results } from "./use-results";


export function TraitsTopic({ results }: { results: Results }) {
  const T = t.dna.traitsTopic;
  const markers = useMemo(() => readMarkers(results), [results]);
  const traitMarkers = useMemo(() => markers.filter((m) => m.category === "trait" && m.interpretation), [markers]);
  const measured = useMemo(() => traitScores(results), [results]);
  const strong = useMemo(() => scoreGroups(measured).strong, [measured]);
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.traits} lead={T.lead} source={results.markers.source ?? results.scores.source} />
      <Group title={T.markers} hint={T.markersHint} count={traitMarkers.length} tone="info">
        <Highlights items={traitMarkers} more={t.dna.topic.more} render={(m) => <MarkerRow key={`${m.rsid}-${m.label}`} marker={m} />} />
        {markers.length > 0 && (
          <ShowAll label={T.allMarkers(markers.length)}>
            <MarkerList markers={markers} />
          </ShowAll>
        )}
      </Group>
      <Group title={T.measured} hint={T.measuredHint} count={strong.length}>
        <Highlights items={strong} more={t.dna.topic.more} render={(s) => <ScoreRow key={s.pgs_id} score={s} />} />
        {measured.length > 0 && (
          <ShowAll label={T.allScores(measured.length)}>
            <ScoresList scores={measured} />
          </ShowAll>
        )}
      </Group>
    </div>
  );
}

function phenotypeMeaning(gene: DrugGene): { short: string; long: string } {
  const list = phenotypesOf(gene);
  if (list.length !== 1) return { short: t.dna.drugsTopic.uncertainShort, long: t.dna.drugs.uncertain(list.join(", ")) };
  const long = t.dna.drugsTopic.phenotypes[list[0]] ?? list[0];
  return { short: long.split(":")[0], long };
}


function GeneCard({ gene, guidance }: { gene: DrugGene; guidance: DrugGuidance[] }) {
  const options = gene.diplotype.split(" OR ").map((d) => d.trim()).filter(Boolean);
  const meaning = phenotypeMeaning(gene);
  return (
    <Insight
      tone="attention"
      title={
        <span className="flex items-center gap-2.5">
          {gene.gene}
          <span className="text-[13px] font-normal text-foreground/75">{meaning.short}</span>
          <InfoTip text={meaning.long} />
        </span>
      }
      meta={
        <span className="flex items-center gap-2">
          {options.length > 1 && <span>{t.dna.drugs.alternatives(options.length - 1)}</span>}
          {gene.missing_positions && (
            <span className="inline-flex items-center gap-1 text-brand-pink">
              <AlertTriangle className="size-3" /> {t.dna.drugs.missing}
            </span>
          )}
        </span>
      }
      aside={
        <Genotype value={options[0] ?? "—"} />
      }
      footer={
        guidance.length > 0 && (
          <ShowAll label={t.dna.drugsTopic.related(guidance.length)}>
            <ul className="space-y-1.5">
              {guidance.map((g, i) => (
                <GuidanceLine key={`${g.drug}-${g.source}-${i}`} item={g} />
              ))}
            </ul>
          </ShowAll>
        )
      }
    />
  );
}

export function DrugsTopic({ results }: { results: Results }) {
  const D = t.dna.drugsTopic;
  const value = results.drugs.value;
  const altered = useMemo(() => alteredGenes(value?.genes ?? []), [value]);
  const usable = useMemo(() => (value?.guidance ?? []).filter((g) => g.recommendation), [value]);
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.drugs} lead={D.lead} source={results.drugs.source} />
      <Notice icon={PillIcon}>{t.dna.drugs.disclaimer}</Notice>
      <HowToRead>
        <Lines lines={D.howTo} />
      </HowToRead>
      {value && (
        <>
          <Group title={D.altered} hint={D.alteredHint} count={altered.length} tone="attention">
            {altered.length === 0 ? <Calm>{D.none}</Calm> : <Highlights items={altered} more={t.dna.topic.more} render={(g) => <GeneCard key={g.gene} gene={g} guidance={guidanceFor(value.guidance, [g])} />} />}
          </Group>
          <div className="flex flex-col items-start gap-3">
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
