import { useMemo, useState } from "react";

import type { DrugAnnotation, DrugGene, DrugGuidance } from "@/lib/api";
import { t } from "@/i18n";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { AnnotationRow, GeneRow, GuidanceLine } from "./rows";
import { Chips, ListFrame, matches, usePage } from "./list-frame";




function sourceName(source: string): string {
  return source.replace(/ (Guideline|Label) Annotation$| PGx Association$/, "");
}

export function GeneList({ genes }: { genes: DrugGene[] }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => genes.filter((g) => matches(query, g.gene, g.diplotype, g.phenotype)).sort((a, b) => a.gene.localeCompare(b.gene)), [genes, query]);
  const paged = usePage(filtered, query);
  return (
    <ListFrame
      cards
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.genes}
      onPage={paged.setPage}
      onClear={() => setQuery("")}
      toolbar={<SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchGenes} label={t.dna.list.searchGenes} className="min-w-[9rem] flex-1" />}
    >
      {paged.visible.map((g) => (
        <GeneRow key={g.gene} gene={g} />
      ))}
    </ListFrame>
  );
}

export function GuidanceList({ items }: { items: DrugGuidance[] }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const usable = useMemo(() => items.filter((g) => g.recommendation), [items]);
  const sources = useMemo(() => [...new Set(usable.map((g) => sourceName(g.source)))].sort(), [usable]);
  const searched = useMemo(() => usable.filter((g) => matches(query, g.drug, g.recommendation, ...g.implications)), [usable, query]);
  const filtered = useMemo(() => searched.filter((g) => source === "all" || sourceName(g.source) === source).sort((a, b) => a.drug.localeCompare(b.drug) || a.source.localeCompare(b.source)), [searched, source]);
  const paged = usePage(filtered, `${query}|${source}`);
  return (
    <ListFrame
      cards
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.advice}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setSource("all");
      }}
      toolbar={<SearchField value={query} onChange={setQuery} placeholder={t.dna.drugs.search} label={t.dna.drugs.search} className="min-w-[9rem] flex-1" />}
      chips={
        sources.length > 1 && (
          <Chips label={t.dna.list.sourceLabel} value={source} onChange={setSource} options={[{ value: "all", label: t.dna.all, count: searched.length }, ...sources.map((s) => ({ value: s, label: s, count: searched.filter((g) => sourceName(g.source) === s).length }))]} />
        )
      }
    >
      {paged.visible.map((g, i) => (
        <GuidanceLine key={`${g.drug}-${g.source}-${i}`} item={g} />
      ))}
    </ListFrame>
  );
}

type Level = "all" | "1" | "2" | "3";

export function AnnotationList({ items }: { items: DrugAnnotation[] }) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<Level>("all");
  const [category, setCategory] = useState("all");
  const categories = useMemo(() => [...new Set(items.map((a) => a.category))].sort(), [items]);
  const searched = useMemo(() => items.filter((a) => matches(query, a.drugs, a.gene, a.variant, a.phenotypes, a.text)), [items, query]);
  const inCategory = useMemo(() => searched.filter((a) => category === "all" || a.category === category), [searched, category]);
  const filtered = useMemo(() => inCategory.filter((a) => level === "all" || a.level.startsWith(level)).sort((a, b) => a.level.localeCompare(b.level) || a.drugs.localeCompare(b.drugs)), [inCategory, level]);
  const paged = usePage(filtered, `${query}|${level}|${category}`);
  return (
    <ListFrame
      cards
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.annotations}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setLevel("all");
        setCategory("all");
      }}
      toolbar={
        <>
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.drugs.search} label={t.dna.drugs.search} className="min-w-[9rem] flex-1" />
          <div className="w-44 shrink-0">
            <Select aria-label={t.dna.category} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">{t.dna.allCategories}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </>
      }
      chips={
        <Chips<Level>
          label={t.dna.drugs.levelFilter}
          value={level}
          onChange={setLevel}
          options={(["all", "1", "2", "3"] as Level[]).map((l) => ({ value: l, label: l === "all" ? t.dna.all : t.dna.drugs.level(l), count: inCategory.filter((a) => l === "all" || a.level.startsWith(l)).length }))}
        />
      }
    >
      {paged.visible.map((a) => (
        <AnnotationRow key={`${a.annotation}-${a.variant}`} item={a} />
      ))}
    </ListFrame>
  );
}
