import { useMemo } from "react";

import { t } from "@/i18n";
import { BandScale, Calm, Group, Highlights, HowToRead, Lines, Notice, ShowAll, TopicHeader } from "./topic";
import { clinvarGroups, notableHighlights, scoreGroups } from "./insights";
import { ClinvarList, NotableList } from "./health-lists";
import { ScoresList } from "./scores-list";
import { FindingRow, ScoreRow, VariantRow } from "./rows";
import { diseaseScores, type Results } from "./use-results";

function Note({ children }: { children: string }) {
  return <p className="text-[12.5px] leading-5 text-muted-foreground">{children}</p>;
}

export function FindingsTopic({ results }: { results: Results }) {
  const F = t.dna.findingsTopic;
  const findings = results.clinvar.value ?? [];
  const groups = useMemo(() => clinvarGroups(findings), [findings]);
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.findings} lead={F.lead} source={results.clinvar.source} />
      <Notice>{t.dna.health.disclaimer}</Notice>
      <HowToRead>
        <Lines lines={F.howTo} />
      </HowToRead>
      {findings.length === 0 && !results.clinvar.loading && <Calm>{F.none}</Calm>}
      {groups.doctor.length > 0 && (
        <Group title={F.doctor} hint={F.doctorHint} count={groups.doctor.length} tone="attention">
          <Highlights items={groups.doctor} more={t.dna.topic.more} render={(f) => <FindingRow key={`${f.variant}-${f.pos}`} finding={f} />} />
        </Group>
      )}
      {groups.carrier.length > 0 && (
        <Group title={F.carrier} hint={F.carrierHint} count={groups.carrier.length} tone="info">
          <Note>{F.meaningCarrier}</Note>
          <Highlights items={groups.carrier} more={t.dna.topic.more} render={(f) => <FindingRow key={`${f.variant}-${f.pos}`} finding={f} />} />
        </Group>
      )}
      {groups.caution.length > 0 && (
        <Group title={F.caution} hint={F.cautionHint} count={groups.caution.length}>
          <ShowAll label={F.cautionShow(groups.caution.length)}>
            <ul className="space-y-2">
              {groups.caution.map((f) => (
                <FindingRow key={`${f.variant}-${f.pos}`} finding={f} />
              ))}
            </ul>
          </ShowAll>
        </Group>
      )}
      {findings.length > 0 && (
        <ShowAll label={F.all(findings.length)}>
          <ClinvarList findings={findings} />
        </ShowAll>
      )}
    </div>
  );
}

export function RisksTopic({ results }: { results: Results }) {
  const R = t.dna.risksTopic;
  const diseases = useMemo(() => diseaseScores(results), [results]);
  const groups = useMemo(() => scoreGroups(diseases), [diseases]);
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.risks} lead={R.lead} source={results.scores.source} />
      <HowToRead>
        <BandScale />
        <Lines lines={R.howTo} />
      </HowToRead>
      <Group title={R.raised} hint={R.raisedHint} count={groups.raised.length} tone="attention">
        {groups.raised.length === 0 ? <Calm>{R.noneRaised}</Calm> : <Highlights items={groups.raised} more={t.dna.topic.more} render={(s) => <ScoreRow key={s.pgs_id} score={s} />} />}
      </Group>
      {groups.lowered.length > 0 && (
        <Group title={R.lowered} hint={R.loweredHint} count={groups.lowered.length} tone="info">
          <Highlights items={groups.lowered} more={t.dna.topic.more} render={(s) => <ScoreRow key={s.pgs_id} score={s} />} />
        </Group>
      )}
      {diseases.length > 0 && (
        <ShowAll label={R.all(diseases.length)}>
          <ScoresList scores={diseases} />
        </ShowAll>
      )}
    </div>
  );
}

export function VariantsTopic({ results }: { results: Results }) {
  const V = t.dna.variantsTopic;
  const variants = results.notable.value ?? [];
  const highlights = useMemo(() => notableHighlights(variants), [variants]);
  return (
    <div className="space-y-7">
      <TopicHeader title={t.dna.nav.variants} lead={V.lead} source={results.notable.source} />
      <HowToRead>
        <Lines lines={V.howTo} />
      </HowToRead>
      <Group title={V.highlights} hint={V.highlightsHint} count={highlights.length} tone="attention">
        {highlights.length === 0 ? <Calm>{V.none}</Calm> : <Highlights items={highlights} more={t.dna.topic.more} render={(v) => <VariantRow key={`${v.variant}-${v.trait}-${v.study}`} variant={v} />} />}
      </Group>
      {variants.length > 0 && (
        <ShowAll label={V.all(variants.length)}>
          <NotableList variants={variants} />
        </ShowAll>
      )}
    </div>
  );
}
