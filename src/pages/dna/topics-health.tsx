import { useMemo } from "react";
import { ExternalLink } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { Band, ClinvarFinding, NotableVariant, PolygenicScore } from "@/lib/api";
import { formatDecimal } from "@/lib/format";
import { t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { BandMeter, StrengthMark, traitName } from "./shared";
import { Calm, Group, Highlights, HowToRead, Insight, ShowAll, Term, TopicHeader } from "./topic";
import { clinvarGroups, notableHighlights, scoreGroups, xLinked } from "./insights";
import { ClinvarList, NotableList } from "./health-lists";
import { ScoresList } from "./scores-list";
import { diseaseScores, type Results } from "./use-results";

function HowToList({ lines }: { lines: string[] }) {
  return (
    <HowToRead>
      <ul className="list-disc space-y-1.5 pl-5">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </HowToRead>
  );
}

function Stars({ finding }: { finding: ClinvarFinding }) {
  return (
    <Term
      explain={t.dna.terms.stars}
      label={
        <span className="inline-flex items-center gap-0.5">
          {[1, 2, 3, 4].map((n) => (
            <span key={n} aria-hidden="true" className={n <= finding.stars ? "text-brand-lavender" : "text-foreground/15"}>
              ★
            </span>
          ))}
          <span className="ml-1">{t.dna.health.evidence[finding.evidence]}</span>
        </span>
      }
    />
  );
}

function FindingCard({ finding, meaning, tone }: { finding: ClinvarFinding; meaning: string; tone: "attention" | "info" | "calm" }) {
  const conditions = finding.conditions.slice(0, 3);
  return (
    <Insight
      tone={tone}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {finding.gene}
          <span className="text-[13px] font-normal text-muted-foreground">{conditions.join(" · ") || finding.variant}</span>
        </span>
      }
      meta={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono">{finding.variant}</span>
          <span>
            {finding.genotype} · {t.dna.health.copies(finding.copies)}
          </span>
          <Stars finding={finding} />
          <button type="button" className="inline-flex cursor-pointer items-center gap-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void openExternal(`https://www.ncbi.nlm.nih.gov/clinvar/variation/${finding.clinvar_id}/`)}>
            ClinVar <ExternalLink className="size-3" />
          </button>
        </span>
      }
    >
      {meaning}
    </Insight>
  );
}

export function FindingsTopic({ results }: { results: Results }) {
  const F = t.dna.findingsTopic;
  const findings = results.clinvar.value ?? [];
  const groups = useMemo(() => clinvarGroups(findings), [findings]);
  const doctorMeaning = (f: ClinvarFinding) => (f.also_dominant ? F.meaningDominant : F.meaningTwoCopies);
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.findings} lead={F.lead} source={results.clinvar.source} />
      <HowToList lines={F.howTo} />
      {findings.length === 0 && !results.clinvar.loading && <Calm>{F.none}</Calm>}
      {groups.doctor.length > 0 && (
        <Group title={F.doctor} hint={F.doctorHint} count={groups.doctor.length}>
          <Highlights items={groups.doctor} more={t.dna.topic.more} render={(f) => <FindingCard key={`${f.variant}-${f.pos}`} finding={f} meaning={doctorMeaning(f)} tone="attention" />} />
        </Group>
      )}
      {groups.carrier.length > 0 && (
        <Group title={F.carrier} hint={F.carrierHint} count={groups.carrier.length}>
          <Highlights items={groups.carrier} more={t.dna.topic.more} render={(f) => <FindingCard key={`${f.variant}-${f.pos}`} finding={f} meaning={xLinked(f) ? F.meaningCarrierX : F.meaningCarrier} tone="info" />} />
        </Group>
      )}
      {groups.caution.length > 0 && (
        <Group title={F.caution} hint={F.cautionHint} count={groups.caution.length}>
          <ShowAll label={F.cautionShow(groups.caution.length)}>
            <ul className="space-y-2.5">
              {groups.caution.map((f) => (
                <FindingCard key={`${f.variant}-${f.pos}`} finding={f} meaning={F.meaningCaution} tone="calm" />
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

function ScoreCard({ score }: { score: PolygenicScore }) {
  return (
    <Insight
      tone={score.band === "very_high" || score.band === "high" ? "attention" : "calm"}
      title={traitName(score.trait)}
      meta={[t.dna.categories[score.category] ?? score.category, score.pgs_id].join(" · ")}
      aside={<StrengthMark strength={score.strength} />}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <BandMeter band={score.band} />
        <span className="text-[13px] text-foreground/80">{t.dna.bandMeaning[score.band as Band]}</span>
      </div>
    </Insight>
  );
}

function BandLegend() {
  const bands: Band[] = ["very_low", "low", "average", "high", "very_high"];
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {bands.map((b) => (
        <li key={b} className="flex items-center gap-3">
          <BandMeter band={b} />
          <span className="text-[12.5px] text-foreground/75">{t.dna.bandMeaning[b]}</span>
        </li>
      ))}
    </ul>
  );
}

export function RisksTopic({ results }: { results: Results }) {
  const R = t.dna.risksTopic;
  const diseases = useMemo(() => diseaseScores(results), [results]);
  const groups = useMemo(() => scoreGroups(diseases), [diseases]);
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.risks} lead={R.lead} source={results.scores.source} />
      <HowToRead>
        <ul className="list-disc space-y-1.5 pl-5">
          {R.howTo.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <BandLegend />
      </HowToRead>
      <Group title={R.raised} hint={R.raisedHint} count={groups.raised.length}>
        {groups.raised.length === 0 ? (
          <Calm>{R.noneRaised}</Calm>
        ) : (
          <Highlights items={groups.raised} more={t.dna.topic.more} render={(s) => <ScoreCard key={s.pgs_id} score={s} />} />
        )}
      </Group>
      {groups.lowered.length > 0 && (
        <Group title={R.lowered} hint={R.loweredHint} count={groups.lowered.length}>
          <Highlights items={groups.lowered} more={t.dna.topic.more} render={(s) => <ScoreCard key={s.pgs_id} score={s} />} />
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

function VariantCard({ variant }: { variant: NotableVariant }) {
  const or = formatDecimal(variant.odds_ratio);
  return (
    <Insight
      tone="info"
      title={traitName(variant.trait)}
      meta={[variant.gene || null, variant.variant, `${variant.genotype} · ${t.dna.health.copies(variant.copies)}`].filter(Boolean).join(" · ")}
      aside={
        <Badge variant="violet">
          <Term label={t.dna.health.oddsRatio(or)} explain={t.dna.terms.or} />
        </Badge>
      }
    >
      {t.dna.variantsTopic.meaning(or)}
    </Insight>
  );
}

export function VariantsTopic({ results }: { results: Results }) {
  const V = t.dna.variantsTopic;
  const variants = results.notable.value ?? [];
  const highlights = useMemo(() => notableHighlights(variants), [variants]);
  return (
    <div className="space-y-8">
      <TopicHeader title={t.dna.nav.variants} lead={V.lead} source={results.notable.source} />
      <HowToList lines={V.howTo} />
      <Group title={V.highlights} hint={V.highlightsHint} count={highlights.length}>
        {highlights.length === 0 ? (
          <Calm>{V.none}</Calm>
        ) : (
          <Highlights items={highlights} more={t.dna.topic.more} render={(v) => <VariantCard key={`${v.variant}-${v.trait}-${v.study}`} variant={v} />} />
        )}
      </Group>
      {variants.length > 0 && (
        <ShowAll label={V.all(variants.length)}>
          <NotableList variants={variants} />
        </ShowAll>
      )}
    </div>
  );
}
