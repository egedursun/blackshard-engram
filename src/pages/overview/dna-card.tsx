import { useMemo, useState } from "react";

import { formatInteger } from "@/lib/format";
import type { DnaState } from "@/lib/use-dna";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { capitalize, ShareBars } from "@/pages/dna/shared";
import { useResults, diseaseScores } from "@/pages/dna/use-results";
import { alteredGenes, clinvarGroups, scoreGroups } from "@/pages/dna/insights";
import { SectionLink } from "./section-link";
import { LoadError } from "@/components/ui/load-error";

function Tile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
      <dt className="truncate text-[11.5px] text-muted-foreground">{capitalize(label)}</dt>
      <dd className={cn("truncate text-[16px] leading-6 font-semibold tabular-nums", accent ? "text-brand-pink" : "text-foreground")}>{value}</dd>
    </div>
  );
}

function Results({ revision }: { revision: number }) {
  const [attempt, setAttempt] = useState(0);
  const results = useResults(`${revision}:${attempt}`);
  const S = t.dna.summary;
  const regional = results.regional.value;
  const top = useMemo(() => (regional ? Object.fromEntries(Object.entries(regional.shares).sort((a, b) => b[1] - a[1]).slice(0, 4)) : null), [regional]);
  const groups = useMemo(() => clinvarGroups(results.clinvar.value ?? []), [results.clinvar.value]);
  const risks = useMemo(() => scoreGroups(diseaseScores(results)), [results]);
  const genes = results.drugs.value?.genes ?? [];
  const altered = useMemo(() => alteredGenes(genes), [genes]);
  const error = results.regional.error ?? results.mtdna.error ?? results.clinvar.error;
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="min-w-0">{top && <ShareBars shares={top} names={t.dna.regional.names} />}</div>
      <div className="space-y-2 self-start">
        <dl className="grid grid-cols-2 gap-2">
          <Tile label={S.statMaternal} value={results.mtdna.value?.haplogroup ?? "—"} />
          <Tile label={S.statPaternal} value={results.y.value?.haplogroup ?? "—"} />
          <Tile label={S.statDoctor} value={formatInteger(groups.doctor.length)} accent={groups.doctor.length > 0} />
          <Tile label={t.dna.overviewCard.drugs} value={`${formatInteger(altered.length)}/${formatInteger(genes.length)}`} accent={altered.length > 0} />
        </dl>
        <Text variant="caption">{t.dna.overviewCard.line(groups.carrier.length, risks.raised.length)}</Text>
        {error && <LoadError compact title={t.ui.loadError.section} detail={error} onRetry={() => setAttempt((n) => n + 1)} className="items-start px-0 py-2 text-left" />}
      </div>
    </div>
  );
}

export function DnaCard({ dna, onOpen }: { dna: DnaState; onOpen: () => void }) {
  const d = t.overview.dna;
  const done = dna.files.filter((f) => f.analyzedAt !== null).length;
  const description = dna.best ? d.ready(done) : dna.analyzing ? d.analysing : dna.files.length > 0 ? d.waiting : dna.status?.ready ? d.engineReady : d.noEngine;
  return (
    <Section title={d.title} description={description} actions={<SectionLink label={t.common.open} onClick={onOpen} />}>
      {dna.best ? <Results revision={dna.revision} /> : <Text variant="small">{dna.status?.ready ? d.hintReady : d.hintNoEngine}</Text>}
    </Section>
  );
}
