import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, Plus, Tag, UserPlus, X } from "lucide-react";

import { api, toBackendError, type Photo, type PersonRecord } from "@/lib/api";
import { EMPTY_PERSON, subtitle } from "@/lib/people";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ComboPanel, Combobox, type ComboPinned } from "@/components/ui/combobox";
import { PersonAvatar } from "@/components/people/person-avatar";

export const PersonPhotos = createContext<ReadonlyMap<string, Photo>>(new Map());

const known = new Map<string, PersonRecord>();

function remember(person: PersonRecord): PersonRecord {
  known.set(person.id, person);
  return person;
}

async function searchPeople(query: string, offset: number, limit: number) {
  const page = await api.peopleSearch(query, offset, limit);
  page.items.forEach(remember);
  return page;
}

type Lookup = { person: PersonRecord | null; missing: boolean; loading: boolean };

function lookupOf(id: string | null | undefined): Lookup {
  const person = id ? (known.get(id) ?? null) : null;
  return { person, missing: false, loading: Boolean(id) && person === null };
}

export function usePersonLookup(id: string | null | undefined): Lookup {
  const [found, setFound] = useState<Lookup>(() => lookupOf(id));
  useEffect(() => {
    setFound(lookupOf(id));
    if (!id) return;
    let live = true;
    void api.personGet(id).then(
      (person) => live && setFound(person ? { person: remember(person), missing: false, loading: false } : { person: null, missing: true, loading: false }),
      () => live && setFound((f) => ({ ...f, loading: false })),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return found;
}

export function usePerson(id: string | null | undefined): PersonRecord | null {
  return usePersonLookup(id).person;
}

export function PersonLine({ person, selected = false }: { person: PersonRecord; selected?: boolean }) {
  const photos = useContext(PersonPhotos);
  const sub = subtitle(person);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      <PersonAvatar id={person.id} name={person.name} photo={photos.get(person.id)} className="size-8 rounded-full text-[12px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-foreground">{person.name}</span>
        {sub && <span className="block truncate text-[12px] text-muted-foreground">{sub}</span>}
      </span>
      {selected && <Check className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />}
    </span>
  );
}

export function PersonCombobox({ value, onChange, label, placeholder, empty, noneLabel, noneIcon, onNone, disabled, className }: { value: PersonRecord | null; onChange: (person: PersonRecord | null) => void; label: string; placeholder: string; empty?: ReactNode; noneLabel?: string; noneIcon?: ReactNode; onNone?: () => void; disabled?: boolean; className?: string }) {
  return (
    <Combobox<PersonRecord>
      value={value}
      onChange={onChange}
      search={searchPeople}
      itemKey={(p) => p.id}
      renderRow={(p) => <PersonLine person={p} selected={p.id === value?.id} />}
      renderValue={(p) => <PersonLine person={p} />}
      label={label}
      placeholder={placeholder}
      empty={empty}
      pinned={noneLabel ? [{ key: "none", label: noneLabel, icon: noneIcon ?? <UserPlus />, onSelect: () => (onNone ?? (() => onChange(null)))() }] : []}
      disabled={disabled}
      className={className}
    />
  );
}

export function PersonChip({ person, removeLabel, onRemove, disabled }: { person: PersonRecord; removeLabel: string; onRemove: () => void; disabled?: boolean }) {
  const photos = useContext(PersonPhotos);
  return (
    <li className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-accent/50 py-0.5 pr-0.5 pl-0.5 ring-1 ring-inset ring-border/70">
      <PersonAvatar id={person.id} name={person.name} photo={photos.get(person.id)} className="size-6 shrink-0 rounded-full text-[10px]" />
      <span className="min-w-0 truncate text-[13px] font-medium text-foreground" title={person.name}>
        {person.name}
      </span>
      <button type="button" aria-label={removeLabel} title={removeLabel} onClick={onRemove} disabled={disabled} className="hit-44 grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-background/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50">
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

export function PersonMultiPicker({ value, onChange, label, listLabel, addLabel, searchPlaceholder, emptyText, noMatchText, removeLabel, disabled, className }: { value: PersonRecord[]; onChange: (people: PersonRecord[]) => void; label: string; listLabel: string; addLabel: string; searchPlaceholder?: string; emptyText?: string; noMatchText?: string; removeLabel: (name: string) => string; disabled?: boolean; className?: string }) {
  const chosen = new Set(value.map((p) => p.id));
  return (
    <div className={cn("space-y-2", className)}>
      {value.length > 0 && (
        <ul aria-label={listLabel} className="flex flex-wrap gap-1.5">
          {value.map((p) => (
            <PersonChip key={p.id} person={p} removeLabel={removeLabel(p.name)} disabled={disabled} onRemove={() => onChange(value.filter((x) => x.id !== p.id))} />
          ))}
        </ul>
      )}
      <Combobox<PersonRecord>
        value={null}
        onChange={(p) => p && onChange(chosen.has(p.id) ? value.filter((x) => x.id !== p.id) : [...value, p])}
        search={searchPeople}
        itemKey={(p) => p.id}
        renderRow={(p) => <PersonLine person={p} selected={chosen.has(p.id)} />}
        renderValue={(p) => <PersonLine person={p} />}
        label={label}
        placeholder={addLabel}
        searchPlaceholder={searchPlaceholder}
        emptyText={emptyText}
        noMatchText={noMatchText}
        disabled={disabled}
      />
    </div>
  );
}

export function PersonPicker({ selectedId, onPick, onCreated, onLabel, autoFocus, className }: { selectedId?: string | null; onPick: (person: PersonRecord) => void; onCreated: (person: PersonRecord) => void; onLabel?: (name: string) => void; autoFocus?: boolean; className?: string }) {
  const L = t.people.picker;
  const [creating, setCreating] = useState<string | null>(null);
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trailing = useCallback(
    (query: string): ComboPinned[] => {
      const name = query.replace(/\s+/g, " ").trim();
      const out: ComboPinned[] = [];
      if (name && name.length <= 120) out.push({ key: "create", label: L.create(name), icon: <Plus />, onSelect: () => setCreating(name) });
      if (onLabel && name && name.length <= 80) out.push({ key: "label", label: L.labelOnly(name), hint: L.labelOnlyHint, icon: <Tag />, tone: "plain", onSelect: () => onLabel(name) });
      return out;
    },
    [L, onLabel],
  );

  async function create(name: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const person = await api.personCreate({ ...EMPTY_PERSON, name, relation: relation.trim() || null });
      onCreated(person);
      onPick(person);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (creating !== null) {
    return (
      <form
        className={cn("space-y-3 rounded-xl bg-background/60 p-3.5 ring-1 ring-inset ring-border/70", className)}
        onSubmit={(e) => {
          e.preventDefault();
          void create(creating);
        }}
      >
        <div className="flex items-center gap-3">
          <PersonAvatar id="new" name={creating} className="size-9 rounded-full" />
          <span className="min-w-0 truncate text-[14px] font-medium text-foreground">{creating}</span>
        </div>
        <Input autoFocus value={relation} onChange={(e) => setRelation(e.target.value)} placeholder={t.people.form.relationPlaceholder} aria-label={L.relationOptional} maxLength={80} className="h-9 text-[13.5px]" />
        {error && <p className="text-[12px] text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(null)} disabled={busy}>
            {t.people.form.cancel}
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />} {busy ? L.creating : L.add}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <ComboPanel<PersonRecord>
      search={searchPeople}
      itemKey={(p) => p.id}
      renderRow={(p) => <PersonLine person={p} selected={p.id === selectedId} />}
      onChoose={onPick}
      label={L.search}
      searchPlaceholder={L.search}
      trailing={trailing}
      emptyText={L.empty}
      noMatchText={L.empty}
      autoFocus={autoFocus}
      className={cn("overflow-hidden rounded-xl bg-background/60 ring-1 ring-inset ring-border/70", className)}
      listClassName="max-h-72"
    />
  );
}
