import { useMemo, useState } from "react";

import type { Marker, PolygenicScore } from "@/lib/api";
import { t } from "@/i18n";
import { Segmented } from "@/components/ui/segmented";
import { DISEASE_CATEGORIES } from "./health-tab";
import { ScoresList } from "./scores-list";
import { Empty, Panel, SourceLine, usePaged, useSection } from "./shared";

type MarkerFilter = "all" | Marker["category"];
const MARKER_ORDER: Marker["category"][] = ["trait", "ancestry", "health", "carrier", "pgx"];

function MarkerList({ markers }: { markers: Marker[] }) {
  const [filter, setFilter] = useState<MarkerFilter>("all");
  const read = useMemo(() => markers.filter((m) => m.genotype !== null), [markers]);
  const filtered = useMemo(() => read.filter((m) => filter === "all" || m.category === filter), [read, filter]);
  const { visible, more } = usePaged(filtered, filter);
  const present = MARKER_ORDER.filter((c) => read.some((m) => m.category === c));
  return (
    <div className="space-y-4">
      <Segmented<MarkerFilter>
        label={t.dna.traits.markerFilter}
        value={filter}
        onChange={setFilter}
        options={[{ value: "all", label: t.dna.all, count: read.length }, ...present.map((c) => ({ value: c, label: t.dna.traits.markerCategories[c], count: read.filter((m) => m.category === c).length }))]}
      />
      {filtered.length === 0 ? (
        <Empty />
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2">
            {visible.map((m) => (
              <li key={`${m.rsid}-${m.label}`} className="min-w-0 space-y-1.5 rounded-xl bg-background/30 px-4 py-3 ring-1 ring-inset ring-border/70">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate text-[13.5px] font-medium text-foreground" title={m.label}>
                    {m.label}
                  </p>
                  <span className="shrink-0 font-mono text-[12px] text-foreground/80">{m.genotype}</span>
                </div>
                {m.interpretation && <p className="text-[13px] leading-5 text-foreground/80">{m.interpretation}</p>}
                <p className="truncate text-[11.5px] text-muted-foreground">{[m.gene, m.rsid, m.note].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
          {more}
        </>
      )}
    </div>
  );
}

export function TraitsTab({ revision }: { revision: number }) {
  const scores = useSection<PolygenicScore[]>("polygenic_scores", revision);
  const markers = useSection<Marker[]>("markers", revision);
  const measured = useMemo(() => (scores.value ?? []).filter((s) => !DISEASE_CATEGORIES.has(s.category)), [scores.value]);
  return (
    <div className="space-y-10">
      <Panel title={t.dna.traits.scores} description={t.dna.traits.scoresDescription}>
        {!scores.loading && <ScoresList scores={measured} />}
        <SourceLine source={scores.source} />
      </Panel>
      <Panel title={t.dna.traits.markers} description={t.dna.traits.markersDescription}>
        {!markers.loading && <MarkerList markers={markers.value ?? []} />}
        <SourceLine source={markers.source} />
      </Panel>
    </div>
  );
}
