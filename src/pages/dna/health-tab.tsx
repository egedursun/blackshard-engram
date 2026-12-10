import { useMemo, useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { ClinvarFinding, NotableVariant } from "@/lib/api";
import { formatDecimal } from "@/lib/format";
import { t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { capitalize, Empty, Notice, Panel, SourceLine } from "./shared";
import { ListFrame, matches, usePage } from "./list-frame";
import { ScoresList } from "./scores-list";
import { diseaseScores, type Results } from "./use-results";

type ClinvarFilter = "all" | "carrier" | "caution";

function ClinvarList({ findings }: { findings: ClinvarFinding[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ClinvarFilter>("all");
  const searched = useMemo(() => findings.filter((f) => matches(query, f.gene, f.variant, ...f.conditions)), [findings, query]);
  const filtered = useMemo(
    () =>
      searched
        .filter((f) => filter === "all" || (filter === "carrier" ? f.carrier : f.chip_caution))
        .sort((a, b) => Number(a.chip_caution) - Number(b.chip_caution) || b.stars - a.stars || a.gene.localeCompare(b.gene)),
    [searched, filter],
  );
  const paged = usePage(filtered, `${query}|${filter}`);
  return (
    <ListFrame
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.findings}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setFilter("all");
      }}
      toolbar={
        <>
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchClinvar} label={t.dna.list.searchClinvar} className="min-w-[14rem] flex-1" />
          <Segmented<ClinvarFilter>
            label={t.dna.health.clinvar}
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: t.dna.all, count: searched.length },
              { value: "carrier", label: t.dna.health.carrier, count: searched.filter((f) => f.carrier).length },
              { value: "caution", label: t.dna.health.cautionShort, count: searched.filter((f) => f.chip_caution).length },
            ]}
          />
        </>
      }
    >
      {paged.visible.map((f) => {
        const shown = f.conditions.slice(0, 4);
        return (
          <li key={`${f.variant}-${f.pos}`} className="space-y-2.5 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14.5px] font-semibold text-foreground">{f.gene}</span>
              <span className="font-mono text-[12px] text-muted-foreground">{f.variant}</span>
              <Badge variant="outline">{f.genotype}</Badge>
              <Badge variant="outline">{t.dna.health.copies(f.copies)}</Badge>
              {f.carrier && <Badge variant="cyan">{t.dna.health.carrier}</Badge>}
              {f.also_dominant && <Badge variant="warning">{t.dna.health.alsoDominant}</Badge>}
            </div>
            <p className="text-[13.5px] leading-5 text-foreground/85">
              {shown.join(" · ")}
              {f.conditions.length > shown.length && <span className="text-muted-foreground"> · {t.dna.health.moreConditions(f.conditions.length - shown.length)}</span>}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
              <span>{f.significance}</span>
              <span className="inline-flex items-center gap-1">
                {[1, 2, 3, 4].map((n) => (
                  <span key={n} aria-hidden="true" className={n <= f.stars ? "text-brand-lavender" : "text-foreground/15"}>
                    ★
                  </span>
                ))}
                <span className="ml-1">{t.dna.health.evidence[f.evidence]}</span>
              </span>
              <button type="button" className="inline-flex cursor-pointer items-center gap-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void openExternal(`https://www.ncbi.nlm.nih.gov/clinvar/variation/${f.clinvar_id}/`)}>
                ClinVar <ExternalLink className="size-3" />
              </button>
            </div>
            {f.chip_caution && (
              <p className="flex items-start gap-1.5 text-[12.5px] text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {t.dna.health.chipCaution}
              </p>
            )}
          </li>
        );
      })}
    </ListFrame>
  );
}

const NOTABLE_SORTS = ["copies", "odds", "name"] as const;
type NotableSort = (typeof NOTABLE_SORTS)[number];

function NotableList({ variants }: { variants: NotableVariant[] }) {
  const [query, setQuery] = useState("");
  const [strength, setStrength] = useState<"all" | "strong" | "moderate">("all");
  const [sort, setSort] = useState<NotableSort>("copies");
  const searched = useMemo(() => variants.filter((v) => matches(query, v.trait, v.gene, v.variant)), [variants, query]);
  const filtered = useMemo(() => {
    const list = searched.filter((v) => strength === "all" || v.strength === strength);
    if (sort === "name") return list.sort((a, b) => a.trait.localeCompare(b.trait));
    if (sort === "odds") return list.sort((a, b) => b.odds_ratio - a.odds_ratio);
    return list.sort((a, b) => b.copies - a.copies || b.odds_ratio - a.odds_ratio);
  }, [searched, strength, sort]);
  const paged = usePage(filtered, `${query}|${strength}|${sort}`);
  return (
    <ListFrame
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.variants}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setStrength("all");
      }}
      toolbar={
        <>
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchVariants} label={t.dna.list.searchVariants} className="min-w-[14rem] flex-1" />
          <Segmented
            label={t.dna.strengthFilter}
            value={strength}
            onChange={setStrength}
            options={[
              { value: "all", label: t.dna.all, count: searched.length },
              { value: "strong", label: t.dna.health.orStrong, count: searched.filter((v) => v.strength === "strong").length },
              { value: "moderate", label: t.dna.health.orModerate, count: searched.filter((v) => v.strength === "moderate").length },
            ]}
          />
          <div className="w-48">
            <Select aria-label={t.dna.list.sortLabel} value={sort} onChange={(e) => setSort(e.target.value as NotableSort)}>
              {NOTABLE_SORTS.map((s) => (
                <option key={s} value={s}>
                  {t.dna.list.notableSorts[s]}
                </option>
              ))}
            </Select>
          </div>
        </>
      }
    >
      {paged.visible.map((v) => (
        <li key={`${v.variant}-${v.trait}-${v.study}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 px-4 py-3 transition-colors hover:bg-accent/30">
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
    </ListFrame>
  );
}

export function HealthTab({ results }: { results: Results }) {
  const { clinvar, notable, scores } = results;
  const diseases = useMemo(() => diseaseScores(results), [results]);
  return (
    <div className="space-y-10">
      <Notice>{t.dna.health.disclaimer}</Notice>
      <Panel title={t.dna.health.clinvar} description={t.dna.health.clinvarDescription} aside={<SourceLine source={clinvar.source} />}>
        {clinvar.loading ? null : (clinvar.value ?? []).length === 0 ? <Empty /> : <ClinvarList findings={clinvar.value ?? []} />}
      </Panel>
      <Panel title={t.dna.health.scores} description={t.dna.health.scoresDescription} aside={<SourceLine source={scores.source} />}>
        {!scores.loading && (diseases.length === 0 ? <Empty /> : <ScoresList scores={diseases} />)}
      </Panel>
      <Panel title={t.dna.health.notable} description={t.dna.health.notableDescription} aside={<SourceLine source={notable.source} />}>
        {!notable.loading && ((notable.value ?? []).length === 0 ? <Empty /> : <NotableList variants={notable.value ?? []} />)}
      </Panel>
    </div>
  );
}
