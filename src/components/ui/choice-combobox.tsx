import { useCallback, useMemo } from "react";

import { t } from "@/i18n";
import { formatInteger } from "@/lib/format";
import { Combobox } from "@/components/ui/combobox";

export interface Choice {
  key: string;
  label: string;
  count?: number;
}

type Noun = { one: string; other: string };

function fold(text: string): string {
  return text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i").trim();
}

function Row({ choice }: { choice: Choice }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <span className="min-w-0 flex-1 truncate text-[13.5px] text-foreground">{choice.label}</span>
      {choice.count !== undefined && <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">{formatInteger(choice.count)}</span>}
    </span>
  );
}

export function ChoiceCombobox({ value, onChange, choices, label, allLabel, pinned = [], noun, disabled, className }: { value: string; onChange: (key: string) => void; choices: Choice[]; label: string; allLabel: string; pinned?: Choice[]; noun: Noun; disabled?: boolean; className?: string }) {
  const selected = useMemo(() => (value ? (pinned.find((c) => c.key === value) ?? choices.find((c) => c.key === value) ?? { key: value, label: value }) : null), [value, pinned, choices]);
  const search = useCallback(
    async (query: string, offset: number, limit: number) => {
      const needle = fold(query);
      const hits = needle ? choices.filter((c) => fold(c.label).includes(needle)) : choices;
      return { items: hits.slice(offset, offset + limit), total: hits.length };
    },
    [choices],
  );
  return (
    <Combobox<Choice>
      value={selected}
      onChange={(c) => onChange(c?.key ?? "")}
      search={search}
      itemKey={(c) => c.key}
      renderRow={(c) => <Row choice={c} />}
      renderValue={(c) => <span className="min-w-0 flex-1 truncate px-1">{c.label}</span>}
      label={label}
      placeholder={allLabel}
      empty={<span className="min-w-0 flex-1 truncate px-1">{allLabel}</span>}
      pinned={[{ key: "", label: allLabel, onSelect: () => onChange("") }, ...pinned.map((c) => ({ key: `p-${c.key}`, label: c.label, onSelect: () => onChange(c.key) }))]}
      emptyText={t.ui.choice.empty(noun)}
      noMatchText={t.ui.noResults.searched(noun)}
      disabled={disabled}
      className={className}
      size="toolbar"
    />
  );
}
