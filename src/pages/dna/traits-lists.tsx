import { useMemo, useState } from "react";

import type { Marker } from "@/lib/api";
import { t } from "@/i18n";
import { SearchField } from "@/components/ui/search-field";
import { Chips, ListFrame, matches, usePage } from "./list-frame";
import { markerLabel, markerText } from "./shared";
import { MarkerRow } from "./rows";

type MarkerFilter = "all" | Marker["category"];
const MARKER_ORDER: Marker["category"][] = ["trait", "ancestry", "health", "carrier", "pgx"];

export function MarkerList({ markers }: { markers: Marker[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MarkerFilter>("all");
  const searched = useMemo(() => markers.filter((m) => matches(query, m.label, markerLabel(m.label), m.gene, m.rsid, m.interpretation, markerText(m.interpretation))), [markers, query]);
  const filtered = useMemo(() => searched.filter((m) => filter === "all" || m.category === filter), [searched, filter]);
  const paged = usePage(filtered, `${query}|${filter}`);
  const present = MARKER_ORDER.filter((c) => markers.some((m) => m.category === c));
  return (
    <ListFrame
      cards
      page={paged.page}
      pageCount={paged.pageCount}
      total={paged.total}
      noun={t.dna.list.markers}
      onPage={paged.setPage}
      onClear={() => {
        setQuery("");
        setFilter("all");
      }}
      toolbar={<SearchField value={query} onChange={setQuery} placeholder={t.dna.list.searchMarkers} label={t.dna.list.searchMarkers} className="min-w-[9rem] flex-1" />}
      chips={
        present.length > 1 && (
          <Chips<MarkerFilter>
            label={t.dna.traits.markerFilter}
            value={filter}
            onChange={setFilter}
            options={[{ value: "all", label: t.dna.all, count: searched.length }, ...present.map((c) => ({ value: c, label: t.dna.traits.markerCategories[c], count: searched.filter((m) => m.category === c).length }))]}
          />
        )
      }
    >
      {paged.visible.map((m) => (
        <MarkerRow key={`${m.rsid}-${m.label}`} marker={m} />
      ))}
    </ListFrame>
  );
}
