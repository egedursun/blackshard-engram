import { useMemo, useState } from "react";

import type { PolygenicScore, Strength } from "@/lib/api";
import { t } from "@/i18n";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { BandMeter, StrengthMark, traitName } from "./shared";
import { Chips, ListFrame, matches, usePage } from "./list-frame";

const ORDER: Record<Strength, number> = { strong: 0, moderate: 1, weak: 2 };
const EXTREMITY = { very_high: 0, very_low: 0, high: 1, low: 1, average: 2 } as const;
const SORTS = ["strength", "extreme", "name"] as const;
type Sort = (typeof SORTS)[number];
type StrengthFilter = "all" | Strength;

export function ScoresList({ scores }: { scores: PolygenicScore[] }) {
  const [query, setQuery] = useState("");
  const [strength, setStrength] = useState<StrengthFilter>("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<Sort>("strength");
  const searched = useMemo(() => scores.filter((s) => matches(query, s.trait, traitName(s.trait), t.dna.categories[s.category], s.pgs_id)), [scores, query]);
  const inStrength = useMemo(() => searched.filter((s) => strength === "all" || s.strength === strength), [searched, strength]);
  const filtered = useMemo(() => {
    const list = inStrength.filter((s) => category === "all" || s.category === category);
    const byName = (a: PolygenicScore, b: PolygenicScore) => traitName(a.trait).localeCompare(traitName(b.trait));
    if (sort === "name") return list.sort(byName);
    if (sort === "extreme") return list.sort((a, b) => EXTREMITY[a.band] - EXTREMITY[b.band] || ORDER[a.strength] - ORDER[b.strength] || byName(a, b));
    return list.sort((a, b) => ORDER[a.strength] - ORDER[b.strength] || EXTREMITY[a.band] - EXTREMITY[b.band] || byName(a, b));
  }, [inStrength, category, sort]);
  const categories = useMemo(() => [...new Set(scores.map((s) => s.category))].sort((a, b) => (t.dna.categories[a] ?? a).localeCompare(t.dna.categories[b] ?? b)), [scores]);
  const paged = usePage(filtered, `${query}|${strength}|${category}|${sort}`);
  const count = (s: StrengthFilter) => searched.filter((x) => s === "all" || x.strength === s).length;

  return (
    <ListFrame
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.scores}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setStrength("all");
        setCategory("all");
      }}
      toolbar={
        <>
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchTraits} label={t.dna.list.searchTraits} className="min-w-[14rem] flex-1" />
          <Segmented<StrengthFilter>
            label={t.dna.strengthFilter}
            value={strength}
            onChange={setStrength}
            options={[
              { value: "all", label: t.dna.all, count: count("all") },
              { value: "strong", label: t.dna.strengthShort.strong, count: count("strong") },
              { value: "moderate", label: t.dna.strengthShort.moderate, count: count("moderate") },
              { value: "weak", label: t.dna.strengthShort.weak, count: count("weak") },
            ]}
          />
          <div className="w-48">
            <Select aria-label={t.dna.list.sortLabel} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {SORTS.map((s) => (
                <option key={s} value={s}>
                  {t.dna.list.scoreSorts[s]}
                </option>
              ))}
            </Select>
          </div>
        </>
      }
      chips={
        categories.length > 1 && (
          <Chips
            label={t.dna.category}
            value={category}
            onChange={setCategory}
            options={[{ value: "all", label: t.dna.allCategories, count: inStrength.length }, ...categories.map((c) => ({ value: c, label: t.dna.categories[c] ?? c, count: inStrength.filter((s) => s.category === c).length }))]}
          />
        )
      }
    >
      {paged.visible.map((s) => (
        <li key={s.pgs_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 px-4 py-3 transition-colors hover:bg-accent/30 sm:grid-cols-[minmax(0,1fr)_auto_8.5rem]">
          <div className="min-w-0">
            <p className="truncate text-[14px] font-medium text-foreground" title={s.trait}>
              {traitName(s.trait)}
            </p>
            <p className="truncate text-[12px] text-muted-foreground">{[t.dna.categories[s.category] ?? s.category, s.pgs_id].join(" · ")}</p>
          </div>
          <BandMeter band={s.band} />
          <div className="col-span-2 sm:col-span-1">
            <StrengthMark strength={s.strength} />
          </div>
        </li>
      ))}
    </ListFrame>
  );
}
