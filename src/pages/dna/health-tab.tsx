import { useMemo, useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { ClinvarFinding, NotableVariant, PolygenicScore } from "@/lib/api";
import { formatDecimal } from "@/lib/format";
import { t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { capitalize, Empty, Notice, Panel, SourceLine, usePaged, useSection } from "./shared";
import { ScoresList } from "./scores-list";

export const DISEASE_CATEGORIES = new Set(["Cancer", "Cardiovascular disease", "Digestive system disorder", "Immune system disorder", "Metabolic disorder", "Neurological disorder", "Other disease"]);

function ClinvarCard({ finding }: { finding: ClinvarFinding }) {
  const shown = finding.conditions.slice(0, 4);
  return (
    <li className="space-y-2.5 bg-background/30 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14.5px] font-semibold text-foreground">{finding.gene}</span>
        <span className="font-mono text-[12px] text-muted-foreground">{finding.variant}</span>
        <Badge variant="outline">{finding.genotype}</Badge>
        <Badge variant="outline">{t.dna.health.copies(finding.copies)}</Badge>
        {finding.carrier && <Badge variant="cyan">{t.dna.health.carrier}</Badge>}
        {finding.also_dominant && <Badge variant="warning">{t.dna.health.alsoDominant}</Badge>}
      </div>
      <p className="text-[13.5px] leading-5 text-foreground/85">
        {shown.join(" · ")}
        {finding.conditions.length > shown.length && <span className="text-muted-foreground"> · +{finding.conditions.length - shown.length}</span>}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
        <span>{finding.significance}</span>
        <span className="inline-flex items-center gap-1" title={t.dna.health.evidence[finding.evidence]}>
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={n <= finding.stars ? "text-brand-lavender" : "text-foreground/15"}>
              ★
            </span>
          ))}
          <span className="ml-1">{t.dna.health.evidence[finding.evidence]}</span>
        </span>
        <button type="button" className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground" onClick={() => void openExternal(`https://www.ncbi.nlm.nih.gov/clinvar/variation/${finding.clinvar_id}/`)}>
          ClinVar <ExternalLink className="size-3" />
        </button>
      </div>
      {finding.chip_caution && (
        <p className="flex items-start gap-1.5 text-[12.5px] text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {t.dna.health.chipCaution}
        </p>
      )}
    </li>
  );
}

function NotableList({ variants }: { variants: NotableVariant[] }) {
  const [strength, setStrength] = useState<"all" | "strong" | "moderate">("all");
  const filtered = useMemo(() => variants.filter((v) => strength === "all" || v.strength === strength).sort((a, b) => b.copies - a.copies || b.odds_ratio - a.odds_ratio), [variants, strength]);
  const { visible, more } = usePaged(filtered, strength);
  return (
    <div className="space-y-4">
      <Segmented
        label={t.dna.strengthFilter}
        value={strength}
        onChange={setStrength}
        options={[
          { value: "all", label: t.dna.all, count: variants.length },
          { value: "strong", label: t.dna.health.orStrong, count: variants.filter((v) => v.strength === "strong").length },
          { value: "moderate", label: t.dna.health.orModerate, count: variants.filter((v) => v.strength === "moderate").length },
        ]}
      />
      {filtered.length === 0 ? (
        <Empty />
      ) : (
        <>
          <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
            {visible.map((v) => (
              <li key={`${v.variant}-${v.trait}-${v.study}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 bg-background/30 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-foreground" title={v.trait}>
                    {capitalize(v.trait)}
                  </p>
                  <p className="truncate text-[12px] text-muted-foreground">{[v.gene || null, v.variant, `${v.genotype} · ${t.dna.health.copies(v.copies)}`].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="text-right">
                  <p className="text-[14px] font-semibold tabular-nums text-foreground">{t.dna.health.oddsRatio(formatDecimal(v.odds_ratio))}</p>
                  <p className="text-[11.5px] tabular-nums text-muted-foreground">{v.confidence_interval.replace(/^\[|\]$/g, "")}</p>
                </div>
              </li>
            ))}
          </ul>
          {more}
        </>
      )}
    </div>
  );
}

export function HealthTab({ revision }: { revision: number }) {
  const clinvar = useSection<ClinvarFinding[]>("clinvar", revision);
  const notable = useSection<NotableVariant[]>("notable_variants", revision);
  const scores = useSection<PolygenicScore[]>("polygenic_scores", revision);
  const diseases = useMemo(() => (scores.value ?? []).filter((s) => DISEASE_CATEGORIES.has(s.category)), [scores.value]);
  const findings = useMemo(() => [...(clinvar.value ?? [])].sort((a, b) => Number(a.chip_caution) - Number(b.chip_caution) || b.stars - a.stars), [clinvar.value]);
  const { visible, more } = usePaged(findings);

  return (
    <div className="space-y-10">
      <Notice>{t.dna.health.disclaimer}</Notice>
      <Panel title={t.dna.health.clinvar} description={t.dna.health.clinvarDescription}>
        {clinvar.loading ? null : findings.length === 0 ? (
          <Empty />
        ) : (
          <>
            <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
              {visible.map((f) => (
                <ClinvarCard key={`${f.variant}-${f.pos}`} finding={f} />
              ))}
            </ul>
            {more}
          </>
        )}
        <SourceLine source={clinvar.source} />
      </Panel>
      <Panel title={t.dna.health.scores} description={t.dna.health.scoresDescription}>
        {!scores.loading && <ScoresList scores={diseases} />}
        <SourceLine source={scores.source} />
      </Panel>
      <Panel title={t.dna.health.notable} description={t.dna.health.notableDescription}>
        {!notable.loading && <NotableList variants={notable.value ?? []} />}
        <SourceLine source={notable.source} />
      </Panel>
    </div>
  );
}
