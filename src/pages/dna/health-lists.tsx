import { useMemo, useState } from "react";
import type { ClinvarFinding, NotableVariant } from "@/lib/api";
import { t } from "@/i18n";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { traitName } from "./shared";
import { FindingRow, VariantRow } from "./rows";
import { ListFrame, matches, usePage } from "./list-frame";

type ClinvarFilter = "all" | "carrier" | "caution";

export function ClinvarList({ findings }: { findings: ClinvarFinding[] }) {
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
      cards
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
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchClinvar} label={t.dna.list.searchClinvar} className="min-w-[9rem] flex-1" />
          <div className="shrink-0">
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
          </div>
        </>
      }
    >
      {paged.visible.map((f) => (
        <FindingRow key={`${f.variant}-${f.pos}`} finding={f} />
      ))}
    </ListFrame>
  );
}

const NOTABLE_SORTS = ["copies", "odds", "name"] as const;
type NotableSort = (typeof NOTABLE_SORTS)[number];

export function NotableList({ variants }: { variants: NotableVariant[] }) {
  const [query, setQuery] = useState("");
  const [strength, setStrength] = useState<"all" | "strong" | "moderate">("all");
  const [sort, setSort] = useState<NotableSort>("copies");
  const searched = useMemo(() => variants.filter((v) => matches(query, v.trait, traitName(v.trait), v.gene, v.variant)), [variants, query]);
  const filtered = useMemo(() => {
    const list = searched.filter((v) => strength === "all" || v.strength === strength);
    if (sort === "name") return list.sort((a, b) => traitName(a.trait).localeCompare(traitName(b.trait)));
    if (sort === "odds") return list.sort((a, b) => b.odds_ratio - a.odds_ratio);
    return list.sort((a, b) => b.copies - a.copies || b.odds_ratio - a.odds_ratio);
  }, [searched, strength, sort]);
  const paged = usePage(filtered, `${query}|${strength}|${sort}`);
  return (
    <ListFrame
      cards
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
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchVariants} label={t.dna.list.searchVariants} className="min-w-[9rem] flex-1" />
          <div className="shrink-0">
            <Segmented
              label={t.dna.strengthFilter}
              value={strength}
              onChange={setStrength}
              options={[
                { value: "all", label: t.dna.all, count: searched.length },
                { value: "strong", label: t.dna.list.timesStrong, count: searched.filter((v) => v.strength === "strong").length },
                { value: "moderate", label: t.dna.list.timesModerate, count: searched.filter((v) => v.strength === "moderate").length },
              ]}
            />
          </div>
          <div className="w-44 shrink-0">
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
        <VariantRow key={`${v.variant}-${v.trait}-${v.study}`} variant={v} />
      ))}
    </ListFrame>
  );
}
