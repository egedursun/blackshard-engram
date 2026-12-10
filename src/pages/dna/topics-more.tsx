import { useMemo } from "react";
import { AlertTriangle, Pill as PillIcon } from "lucide-react";

import type { DrugGene, DrugGuidance } from "@/lib/api";
import { t } from "@/i18n";
import { Calm, Group, Highlights, HowToRead, Insight, Lines, Notice, Pill, ShowAll, TopicHeader } from "./topic";
import { capitalize } from "./shared";
import { alteredGenes, drugsFor, guidanceFor, phenotypeOf, scoreGroups } from "./insights";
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

function phenotype(gene: DrugGene) {
  return phenotypeOf(gene, t.dna.drugsTopic.phenotypeNames, t.dna.drugsTopic.phenotypes, { name: t.dna.drugsTopic.uncertainShort, meaning: t.dna.drugs.uncertain });
}

function GeneCard({ gene, guidance }: { gene: DrugGene; guidance: DrugGuidance[] }) {
  const D = t.dna.drugsTopic;
  const options = gene.diplotype.split(" OR ").map((d) => d.trim()).filter(Boolean);
  const p = phenotype(gene);
  const medicines = drugsFor(guidance);
  return (
    <Insight
      tone="attention"
      title={
        <span className="flex items-center gap-2.5">
          {gene.gene}
          <Pill tone={p.severity === "high" ? "pink" : "violet"}>{p.name}</Pill>
        </span>
      }
      meta={
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="font-mono">{D.pairLabel(options[0] ?? "—")}</span>
          {options.length > 1 && <span>· {t.dna.drugs.alternatives(options.length - 1)}</span>}
          {gene.missing_positions && (
            <span className="inline-flex items-center gap-1 text-brand-pink">
              <AlertTriangle className="size-3" /> {t.dna.drugs.missing}
            </span>
          )}
        </span>
      }
      footer={
        <div className="space-y-2.5">
          {medicines.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[12px] text-muted-foreground">{D.drugsLabel}</span>
              {medicines.map((m) => (
                <Pill key={m} tone="pink">
                  {capitalize(m)}
                </Pill>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-muted-foreground">{D.noDrugs}</p>
          )}
          {guidance.length > 0 && (
            <ShowAll label={D.showAdvice(guidance.length)}>
              <ul className="space-y-1.5">
                {guidance.map((g, i) => (
                  <GuidanceLine key={`${g.drug}-${g.source}-${i}`} item={g} />
                ))}
              </ul>
            </ShowAll>
          )}
        </div>
      }
    >
      {p.meaning}
    </Insight>
  );
}

export function DrugsTopic({ results }: { results: Results }) {
  const D = t.dna.drugsTopic;
  const value = results.drugs.value;
  const altered = useMemo(() => alteredGenes(value?.genes ?? []), [value]);
  const usable = useMemo(() => (value?.guidance ?? []).filter((g) => g.recommendation), [value]);
  const medicineMarkers = useMemo(() => readMarkers(results).filter((m) => m.category === "pgx"), [results]);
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
            {medicineMarkers.length > 0 && (
              <ShowAll label={D.allMarkers(medicineMarkers.length)}>
                <MarkerList markers={medicineMarkers} />
              </ShowAll>
            )}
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
