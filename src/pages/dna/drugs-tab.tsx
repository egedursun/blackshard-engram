import { useMemo, useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { DrugAnnotation, DrugGene, DrugGuidance } from "@/lib/api";
import { t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { capitalize, Empty, Notice, Panel, SourceLine } from "./shared";
import { Chips, ListFrame, matches, usePage } from "./list-frame";
import type { Results } from "./use-results";

function alternatives(diplotype: string): string[] {
  return diplotype.split(" OR ").map((d) => d.trim()).filter(Boolean);
}

function phenotypes(text: string): string[] {
  return [...new Set(text.split(" / ").map((p) => p.trim()).filter(Boolean))];
}

function listOf(text: string): string {
  return text.split(";").map((x) => x.trim()).filter(Boolean).join(", ");
}

function sourceName(source: string): string {
  return source.replace(/ (Guideline|Label) Annotation$| PGx Association$/, "");
}

function GeneList({ genes }: { genes: DrugGene[] }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => genes.filter((g) => matches(query, g.gene, g.diplotype, g.phenotype)).sort((a, b) => a.gene.localeCompare(b.gene)), [genes, query]);
  const paged = usePage(filtered, query);
  return (
    <ListFrame
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.genes}
      onPage={paged.setPage}
      onClear={() => setQuery("")}
      toolbar={<SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchGenes} label={t.dna.list.searchGenes} className="min-w-[14rem] flex-1" />}
    >
      {paged.visible.map((g) => {
        const options = alternatives(g.diplotype);
        const effects = phenotypes(g.phenotype);
        return (
          <li key={g.gene} className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[88px_minmax(0,1.2fr)_minmax(0,1fr)]">
            <span className="text-[14px] font-semibold text-foreground">{g.gene}</span>
            <div className="min-w-0 space-y-0.5">
              <p className="truncate font-mono text-[12.5px] text-foreground/85" title={options.join("\n")}>
                {options[0] ?? "—"}
              </p>
              {options.length > 1 && <p className="text-[11.5px] text-muted-foreground">{t.dna.drugs.alternatives(options.length - 1)}</p>}
              {g.missing_positions && (
                <p className="flex items-center gap-1 text-[11.5px] text-warning">
                  <AlertTriangle className="size-3" /> {t.dna.drugs.missing}
                </p>
              )}
            </div>
            <p className="col-start-2 min-w-0 text-[13px] leading-5 text-foreground/80 sm:col-start-3">{effects.length === 0 ? <span className="text-muted-foreground/60">—</span> : effects.length === 1 ? effects[0] : t.dna.drugs.uncertain(effects.join(", "))}</p>
          </li>
        );
      })}
    </ListFrame>
  );
}

function GuidanceList({ items }: { items: DrugGuidance[] }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const usable = useMemo(() => items.filter((g) => g.recommendation), [items]);
  const sources = useMemo(() => [...new Set(usable.map((g) => sourceName(g.source)))].sort(), [usable]);
  const searched = useMemo(() => usable.filter((g) => matches(query, g.drug, g.recommendation, ...g.implications)), [usable, query]);
  const filtered = useMemo(() => searched.filter((g) => source === "all" || sourceName(g.source) === source).sort((a, b) => a.drug.localeCompare(b.drug) || a.source.localeCompare(b.source)), [searched, source]);
  const paged = usePage(filtered, `${query}|${source}`);
  return (
    <ListFrame
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.advice}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setSource("all");
      }}
      toolbar={<SearchField value={query} onChange={setQuery} placeholder={t.dna.drugs.search} label={t.dna.drugs.search} className="min-w-[14rem] flex-1" />}
      chips={
        sources.length > 1 && (
          <Chips label={t.dna.list.sourceLabel} value={source} onChange={setSource} options={[{ value: "all", label: t.dna.all, count: searched.length }, ...sources.map((s) => ({ value: s, label: s, count: searched.filter((g) => sourceName(g.source) === s).length }))]} />
        )
      }
    >
      {paged.visible.map((g, i) => {
        const implications = g.implications.filter((x) => !x.endsWith(": n/a"));
        return (
          <li key={`${g.drug}-${g.source}-${i}`} className="space-y-1.5 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold text-foreground">{capitalize(g.drug)}</span>
              <Badge variant="outline">{sourceName(g.source)}</Badge>
              {g.classification && g.classification !== "Unspecified" && <Badge variant={g.classification === "Strong" ? "violet" : "outline"}>{g.classification}</Badge>}
            </div>
            <p className="text-[13.5px] leading-5 text-foreground/85">{g.recommendation}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
              {implications.length > 0 && <span>{implications.join(" · ")}</span>}
              {g.url && (
                <button type="button" className="inline-flex cursor-pointer items-center gap-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void openExternal(g.url)}>
                  {t.dna.drugs.open} <ExternalLink className="size-3" />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ListFrame>
  );
}

type Level = "all" | "1" | "2" | "3";

function AnnotationList({ items }: { items: DrugAnnotation[] }) {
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
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.drugs.search} label={t.dna.drugs.search} className="min-w-[14rem] flex-1" />
          <div className="w-48">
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
        <li key={`${a.annotation}-${a.variant}`} className="space-y-1.5 px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold text-foreground">{capitalize(listOf(a.drugs))}</span>
            <Badge variant={a.level.startsWith("1") ? "violet" : "outline"}>{t.dna.drugs.level(a.level)}</Badge>
            <Badge variant="outline">{a.category}</Badge>
          </div>
          <p className="text-[13.5px] leading-5 text-foreground/85">{a.text}</p>
          <p className="line-clamp-2 text-[12px] text-muted-foreground" title={a.variant}>
            {[listOf(a.gene), a.variant, a.genotype, listOf(a.phenotypes)].filter(Boolean).join(" · ")}
          </p>
        </li>
      ))}
    </ListFrame>
  );
}

export function DrugsTab({ results }: { results: Results }) {
  const { drugs } = results;
  const value = drugs.value;
  return (
    <div className="space-y-10">
      <Notice>{t.dna.drugs.disclaimer}</Notice>
      {drugs.loading ? null : !value ? (
        <Empty />
      ) : (
        <>
          <Panel title={t.dna.drugs.genes} description={t.dna.drugs.genesDescription} aside={<SourceLine source={drugs.source} />}>
            <GeneList genes={value.genes} />
          </Panel>
          <Panel title={t.dna.drugs.guidance} description={t.dna.drugs.guidanceDescription}>
            <GuidanceList items={value.guidance} />
          </Panel>
          <Panel title={t.dna.drugs.annotations} description={t.dna.drugs.annotationsDescription}>
            <AnnotationList items={value.annotations} />
          </Panel>
        </>
      )}
    </div>
  );
}
