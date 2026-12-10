import { useMemo, useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";

import { openExternal } from "@/lib/api/core";
import type { DrugAnnotation, DrugGene, DrugGuidance, DrugResponse } from "@/lib/api";
import { locale, t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
import { capitalize, Empty, Notice, Panel, SourceLine, usePaged, useSection } from "./shared";

function alternatives(diplotype: string): string[] {
  return diplotype.split(" OR ").map((d) => d.trim()).filter(Boolean);
}

function phenotypes(text: string): string[] {
  return [...new Set(text.split(" / ").map((p) => p.trim()).filter(Boolean))];
}

function GeneRow({ gene }: { gene: DrugGene }) {
  const options = alternatives(gene.diplotype);
  const effects = phenotypes(gene.phenotype);
  return (
    <li className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-4 gap-y-1 bg-background/30 px-4 py-3 sm:grid-cols-[88px_minmax(0,1.2fr)_minmax(0,1fr)]">
      <span className="text-[14px] font-semibold text-foreground">{gene.gene}</span>
      <div className="min-w-0">
        <p className="truncate font-mono text-[12.5px] text-foreground/85" title={options.join("\n")}>
          {options[0] ?? "—"}
        </p>
        {options.length > 1 && <p className="text-[11.5px] text-muted-foreground">{t.dna.drugs.alternatives(options.length - 1)}</p>}
        {gene.missing_positions && (
          <p className="flex items-center gap-1 text-[11.5px] text-warning">
            <AlertTriangle className="size-3" /> {t.dna.drugs.missing}
          </p>
        )}
      </div>
      <p className="col-start-2 min-w-0 text-[13px] leading-5 text-foreground/80 sm:col-start-3">{effects.length === 0 ? <span className="text-muted-foreground/60">—</span> : effects.length === 1 ? effects[0] : t.dna.drugs.uncertain(effects.join(", "))}</p>
    </li>
  );
}

function matches(query: string, ...fields: string[]): boolean {
  if (!query) return true;
  const q = query.toLocaleLowerCase(locale());
  return fields.some((f) => f.toLocaleLowerCase(locale()).includes(q));
}

function GuidanceList({ items, query }: { items: DrugGuidance[]; query: string }) {
  const filtered = useMemo(
    () => items.filter((g) => g.recommendation && matches(query, g.drug, g.implications.join(" "))).sort((a, b) => a.drug.localeCompare(b.drug) || a.source.localeCompare(b.source)),
    [items, query],
  );
  const { visible, more } = usePaged(filtered, query);
  if (filtered.length === 0) return <Empty />;
  return (
    <>
      <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
        {visible.map((g, i) => (
          <li key={`${g.drug}-${g.source}-${i}`} className="space-y-1.5 bg-background/30 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold text-foreground">{capitalize(g.drug)}</span>
              <Badge variant="outline">{g.source.replace(/ (Guideline|Label) Annotation$| PGx Association$/, "")}</Badge>
              {g.classification && g.classification !== "Unspecified" && <Badge variant={g.classification === "Strong" ? "violet" : "outline"}>{g.classification}</Badge>}
            </div>
            <p className="text-[13.5px] leading-5 text-foreground/85">{g.recommendation}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
              {g.implications.filter((x) => !x.endsWith(": n/a")).length > 0 && <span>{g.implications.filter((x) => !x.endsWith(": n/a")).join(" · ")}</span>}
              {g.url && (
                <button type="button" className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground" onClick={() => void openExternal(g.url)}>
                  {t.dna.drugs.open} <ExternalLink className="size-3" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {more}
    </>
  );
}

type Level = "all" | "1" | "2" | "3";

function AnnotationList({ items, query }: { items: DrugAnnotation[]; query: string }) {
  const [level, setLevel] = useState<Level>("all");
  const searched = useMemo(() => items.filter((a) => matches(query, a.drugs, a.gene, a.variant, a.phenotypes)), [items, query]);
  const filtered = useMemo(() => searched.filter((a) => level === "all" || a.level.startsWith(level)).sort((a, b) => a.level.localeCompare(b.level) || a.drugs.localeCompare(b.drugs)), [searched, level]);
  const { visible, more } = usePaged(filtered, `${level}|${query}`);
  const count = (l: Level) => searched.filter((a) => l === "all" || a.level.startsWith(l)).length;
  return (
    <div className="space-y-4">
      <Segmented<Level>
        label={t.dna.drugs.levelFilter}
        value={level}
        onChange={setLevel}
        options={[
          { value: "all", label: t.dna.all, count: count("all") },
          { value: "1", label: t.dna.drugs.level("1"), count: count("1") },
          { value: "2", label: t.dna.drugs.level("2"), count: count("2") },
          { value: "3", label: t.dna.drugs.level("3"), count: count("3") },
        ]}
      />
      {filtered.length === 0 ? (
        <Empty />
      ) : (
        <>
          <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
            {visible.map((a) => (
              <li key={`${a.annotation}-${a.variant}`} className="space-y-1.5 bg-background/30 px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-foreground">{capitalize(a.drugs.split(";").join(", "))}</span>
                  <Badge variant={a.level.startsWith("1") ? "violet" : "outline"}>{t.dna.drugs.level(a.level)}</Badge>
                  <Badge variant="outline">{a.category}</Badge>
                </div>
                <p className="text-[13.5px] leading-5 text-foreground/85">{a.text}</p>
                <p className="line-clamp-2 text-[12px] text-muted-foreground" title={a.variant}>{[a.gene.split(";").join(", "), a.variant, a.genotype, a.phenotypes.split(";").join(", ")].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
          {more}
        </>
      )}
    </div>
  );
}

export function DrugsTab({ revision }: { revision: number }) {
  const drugs = useSection<DrugResponse>("drug_response", revision);
  const [query, setQuery] = useState("");
  const value = drugs.value;
  return (
    <div className="space-y-10">
      <Notice>{t.dna.drugs.disclaimer}</Notice>
      {!drugs.loading && !value ? (
        <Empty />
      ) : value ? (
        <>
          <Panel title={t.dna.drugs.genes} description={t.dna.drugs.genesDescription}>
            <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
              {[...value.genes].sort((a, b) => a.gene.localeCompare(b.gene)).map((g) => (
                <GeneRow key={g.gene} gene={g} />
              ))}
            </ul>
            <SourceLine source={drugs.source} />
          </Panel>
          <SearchField value={query} onChange={setQuery} placeholder={t.dna.drugs.search} label={t.dna.drugs.search} className="max-w-md" />
          <Panel title={t.dna.drugs.guidance} description={t.dna.drugs.guidanceDescription}>
            <GuidanceList items={value.guidance} query={query} />
          </Panel>
          <Panel title={t.dna.drugs.annotations} description={t.dna.drugs.annotationsDescription}>
            <AnnotationList items={value.annotations} query={query} />
          </Panel>
        </>
      ) : null}
    </div>
  );
}
