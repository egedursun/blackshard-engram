import { useMemo, useState } from "react";

import type { PolygenicScore, Strength } from "@/lib/api";
import { t } from "@/i18n";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { BandMeter, capitalize, Empty, StrengthMark, usePaged } from "./shared";

const ORDER: Record<Strength, number> = { strong: 0, moderate: 1, weak: 2 };
const EXTREMITY = { very_high: 0, very_low: 0, high: 1, low: 1, average: 2 } as const;

type StrengthFilter = "all" | Strength;

export function ScoresList({ scores }: { scores: PolygenicScore[] }) {
  const [strength, setStrength] = useState<StrengthFilter>("all");
  const [category, setCategory] = useState("all");
  const categories = useMemo(() => [...new Set(scores.map((s) => s.category))].sort((a, b) => (t.dna.categories[a] ?? a).localeCompare(t.dna.categories[b] ?? b)), [scores]);
  const filtered = useMemo(
    () =>
      scores
        .filter((s) => (strength === "all" || s.strength === strength) && (category === "all" || s.category === category))
        .sort((a, b) => ORDER[a.strength] - ORDER[b.strength] || EXTREMITY[a.band] - EXTREMITY[b.band] || a.trait.localeCompare(b.trait)),
    [scores, strength, category],
  );
  const { visible, more } = usePaged(filtered, `${strength}|${category}`);
  const count = (s: StrengthFilter) => scores.filter((x) => (s === "all" || x.strength === s) && (category === "all" || x.category === category)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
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
        {categories.length > 1 && (
          <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t.dna.category} className="h-8 w-auto min-w-44 text-[13px]">
            <option value="all">{t.dna.allCategories}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {t.dna.categories[c] ?? c}
              </option>
            ))}
          </Select>
        )}
      </div>
      {filtered.length === 0 ? (
        <Empty />
      ) : (
        <>
          <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl ring-1 ring-inset ring-border/70">
            {visible.map((s) => (
              <li key={s.pgs_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 bg-background/30 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-foreground" title={s.trait}>
                    {capitalize(s.trait)}
                  </p>
                  <p className="truncate text-[12px] text-muted-foreground">{[t.dna.categories[s.category] ?? s.category, s.pgs_id].join(" · ")}</p>
                </div>
                <BandMeter band={s.band} />
                <div className="col-span-2 sm:col-span-1 sm:w-32">
                  <StrengthMark strength={s.strength} />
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
