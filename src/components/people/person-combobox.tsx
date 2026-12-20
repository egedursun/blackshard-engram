import { useCallback } from "react";
import { UserPlus } from "lucide-react";

import { api, type PersonRecord } from "@/lib/api";
import { Combobox } from "@/components/ui/combobox";
import { PersonAvatar } from "@/components/people/person-avatar";

function context(p: PersonRecord): string {
  return [p.relation, p.organization].filter(Boolean).join(" · ");
}

function Line({ person }: { person: PersonRecord }) {
  const sub = context(person);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <PersonAvatar id={person.id} name={person.name} className="size-8 text-[12px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-foreground">{person.name}</span>
        {sub && <span className="block truncate text-[12px] text-muted-foreground">{sub}</span>}
      </span>
    </span>
  );
}

export function PersonCombobox({ value, onChange, label, placeholder, noneLabel, onNone, disabled, className }: { value: PersonRecord | null; onChange: (person: PersonRecord | null) => void; label: string; placeholder: string; noneLabel?: string; onNone?: () => void; disabled?: boolean; className?: string }) {
  const search = useCallback((query: string, offset: number, limit: number) => api.peopleSearch(query, offset, limit), []);
  return (
    <Combobox<PersonRecord>
      value={value}
      onChange={onChange}
      search={search}
      itemKey={(p) => p.id}
      renderRow={(p) => <Line person={p} />}
      renderValue={(p) => <Line person={p} />}
      label={label}
      placeholder={placeholder}
      pinned={noneLabel ? [{ key: "none", label: noneLabel, icon: <UserPlus className="size-4" aria-hidden="true" />, onSelect: () => (onNone ?? (() => onChange(null)))() }] : []}
      disabled={disabled}
      className={className}
    />
  );
}
