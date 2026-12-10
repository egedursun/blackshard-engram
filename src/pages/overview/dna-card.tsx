import type { ClinvarFinding, Haplogroup, RegionalAncestry } from "@/lib/api";
import type { DnaState } from "@/lib/use-dna";
import { t } from "@/i18n";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { InlineError } from "@/components/ui/inline-error";
import { ShareBars, useSection } from "@/pages/dna/shared";
import { SectionLink } from "./section-link";

function Results({ revision }: { revision: number }) {
  const regional = useSection<RegionalAncestry>("regional_ancestry", revision);
  const mtdna = useSection<Haplogroup>("mtdna", revision);
  const y = useSection<Haplogroup>("y", revision);
  const clinvar = useSection<ClinvarFinding[]>("clinvar", revision);
  const findings = clinvar.value ?? [];
  const top = regional.value ? Object.fromEntries(Object.entries(regional.value.shares).sort((a, b) => b[1] - a[1]).slice(0, 4)) : null;
  const error = regional.error ?? mtdna.error ?? clinvar.error;
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="min-w-0">{top && <ShareBars shares={top} names={t.dna.regional.names} />}</div>
      <dl className="grid grid-cols-2 gap-2 self-start">
        <div className="rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
          <dt className="text-[11.5px] text-muted-foreground">{t.dna.lineages.maternal}</dt>
          <dd className="truncate text-[16px] leading-6 font-semibold text-foreground">{mtdna.value?.haplogroup ?? "—"}</dd>
        </div>
        <div className="rounded-lg bg-background/40 px-3 py-2.5 ring-1 ring-inset ring-border/60">
          <dt className="text-[11.5px] text-muted-foreground">{t.dna.lineages.paternal}</dt>
          <dd className="truncate text-[16px] leading-6 font-semibold text-foreground">{y.value?.haplogroup ?? "—"}</dd>
        </div>
        <div className="col-span-2">
          <Text variant="caption">{t.overview.dna.findings(findings.length, findings.filter((f) => f.carrier).length)}</Text>
          {error && <InlineError message={error} />}
        </div>
      </dl>
    </div>
  );
}

export function DnaCard({ dna, onOpen }: { dna: DnaState; onOpen: () => void }) {
  const d = t.overview.dna;
  const done = dna.files.filter((f) => f.status === "done").length;
  const description = dna.best ? d.ready(done) : dna.analyzing ? d.analysing : dna.files.length > 0 ? d.waiting : dna.status?.ready ? d.engineReady : d.noEngine;
  return (
    <Section title={d.title} description={description} actions={<SectionLink label={t.common.open} onClick={onOpen} />}>
      {dna.best ? <Results revision={dna.revision} /> : <Text variant="small">{dna.status?.ready ? d.hintReady : d.hintNoEngine}</Text>}
    </Section>
  );
}
