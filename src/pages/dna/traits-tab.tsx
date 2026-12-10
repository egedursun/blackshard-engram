import { useMemo, useState } from "react";

import type { Marker } from "@/lib/api";
import { t } from "@/i18n";
import { SearchField } from "@/components/ui/search-field";
import { ScoresList } from "./scores-list";
import { Empty, Panel, SourceLine } from "./shared";
import { Chips, ListFrame, matches, usePage } from "./list-frame";
import { readMarkers, traitScores, type Results } from "./use-results";

type MarkerFilter = "all" | Marker["category"];
const MARKER_ORDER: Marker["category"][] = ["trait", "ancestry", "health", "carrier", "pgx"];

function MarkerList({ markers }: { markers: Marker[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MarkerFilter>("all");
  const searched = useMemo(() => markers.filter((m) => matches(query, m.label, m.gene, m.rsid, m.interpretation)), [markers, query]);
  const filtered = useMemo(() => searched.filter((m) => filter === "all" || m.category === filter), [searched, filter]);
  const paged = usePage(filtered, `${query}|${filter}`);
  const present = MARKER_ORDER.filter((c) => markers.some((m) => m.category === c));
  return (
    <ListFrame
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.markers}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setFilter("all");
      }}
      toolbar={<SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchMarkers} label={t.dna.list.searchMarkers} className="min-w-[14rem] flex-1" />}
      chips={
        <Chips<MarkerFilter>
          label={t.dna.traits.markerFilter}
          value={filter}
          onChange={setFilter}
          options={[{ value: "all", label: t.dna.all, count: searched.length }, ...present.map((c) => ({ value: c, label: t.dna.traits.markerCategories[c], count: searched.filter((m) => m.category === c).length }))]}
        />
      }
    >
      {paged.visible.map((m) => (
        <li key={`${m.rsid}-${m.label}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-6 px-4 py-3 transition-colors hover:bg-accent/30">
          <div className="min-w-0 space-y-1">
            <p className="truncate text-[14px] font-medium text-foreground" title={m.label}>
              {m.label}
            </p>
            {m.interpretation && <p className="text-[13px] leading-5 text-foreground/80">{m.interpretation}</p>}
            <p className="truncate text-[12px] text-muted-foreground">{[t.dna.traits.markerCategories[m.category], m.gene, m.rsid, m.note].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="rounded-md bg-accent px-2 py-1 font-mono text-[12.5px] text-foreground/90 ring-1 ring-inset ring-border/70">{m.genotype}</span>
        </li>
      ))}
    </ListFrame>
  );
}

export function TraitsTab({ results }: { results: Results }) {
  const { scores, markers } = results;
  const measured = useMemo(() => traitScores(results), [results]);
  const read = useMemo(() => readMarkers(results), [results]);
  return (
    <div className="space-y-10">
      <Panel title={t.dna.traits.scores} description={t.dna.traits.scoresDescription} aside={<SourceLine source={scores.source} />}>
        {!scores.loading && (measured.length === 0 ? <Empty /> : <ScoresList scores={measured} />)}
      </Panel>
      <Panel title={t.dna.traits.markers} description={t.dna.traits.markersDescription} aside={<SourceLine source={markers.source} />}>
        {!markers.loading && (read.length === 0 ? <Empty /> : <MarkerList markers={read} />)}
      </Panel>
    </div>
  );
}
