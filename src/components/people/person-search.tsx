import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Loader2, Plus, Search, Tag } from "lucide-react";

import { api, toBackendError, type Photo, type PersonRecord } from "@/lib/api";
import { EMPTY_PERSON, compareNames, digits, matchesQuery, personHaystack, subtitle } from "@/lib/people";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { PersonAvatar } from "./person-avatar";

const SHOWN = 8;

export function PersonSearch({
  people,
  photos,
  selectedId,
  onPick,
  onCreated,
  onLabel,
  autoFocus,
  className,
}: {
  people: PersonRecord[];
  photos: Map<string, Photo>;
  selectedId?: string | null;
  onPick: (person: PersonRecord) => void;
  onCreated: (person: PersonRecord) => void;
  onLabel?: (name: string) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const L = t.people.picker;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const ids = useId();

  const index = useMemo(() => people.map((p) => ({ p, hay: personHaystack(p), num: p.contacts.map((c) => digits(c.value)).join(" ") })), [people]);
  const matches = useMemo(() => {
    const q = query.trim();
    const found = index.filter((x) => matchesQuery(x.hay, x.num, q)).map((x) => x.p);
    return q ? found : [...found].sort((a, b) => compareNames(a.name, b.name));
  }, [index, query]);
  const shown = matches.slice(0, SHOWN);
  const name = query.replace(/\s+/g, " ").trim();
  const canCreate = name.length > 0 && name.length <= 120;
  const canLabel = Boolean(onLabel) && name.length > 0 && name.length <= 80;
  const labelRow = shown.length + (canCreate ? 1 : 0);
  const rows = labelRow + (canLabel ? 1 : 0);

  function move(delta: number) {
    if (rows === 0) return;
    const next = (active + delta + rows) % rows;
    setActive(next);
    listRef.current?.querySelectorAll<HTMLElement>("[data-row]")[next]?.scrollIntoView({ block: "nearest" });
  }

  function choose(i: number) {
    if (i < shown.length) onPick(shown[i]);
    else if (canCreate && i === shown.length) setCreating(true);
    else if (canLabel && i === labelRow) onLabel?.(name);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
    }
  }

  async function create() {
    if (!canCreate || busy) return;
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

  if (creating) {
    return (
      <form
        className={cn("space-y-3 rounded-xl bg-background/60 p-3.5 ring-1 ring-inset ring-border/70", className)}
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <div className="flex items-center gap-3">
          <PersonAvatar id="new" name={name} className="size-9" />
          <span className="min-w-0 truncate text-[14px] font-medium text-foreground">{name}</span>
        </div>
        <Input autoFocus value={relation} onChange={(e) => setRelation(e.target.value)} placeholder={t.people.form.relationPlaceholder} aria-label={L.relationOptional} maxLength={80} className="h-9 text-[13.5px]" />
        {error && <p className="text-[12px] text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(false)} disabled={busy}>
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
    <div className={cn("overflow-hidden rounded-xl bg-background/60 ring-1 ring-inset ring-border/70", className)}>
      <div className="relative border-b border-border/60">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={L.search}
          aria-label={L.search}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${ids}-list`}
          aria-activedescendant={rows > 0 ? `${ids}-row-${active}` : undefined}
          spellCheck={false}
          className="h-11 w-full bg-transparent pr-3 pl-10 text-[14px] text-foreground outline-none placeholder:text-muted-foreground/70"
        />
      </div>
      <ul ref={listRef} id={`${ids}-list`} role="listbox" className="max-h-72 overflow-y-auto p-1.5 scrollbar-thin">
        {shown.map((p, i) => (
          <li key={p.id} id={`${ids}-row-${i}`} data-row role="option" aria-selected={i === active}>
            <button
              type="button"
              onMouseEnter={() => setActive(i)}
              onClick={() => onPick(p)}
              className={cn("flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none", i === active ? "bg-accent" : "hover:bg-accent/50")}
            >
              <PersonAvatar id={p.id} name={p.name} photo={photos.get(p.id)} className="size-8" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-foreground">{p.name}</span>
                {subtitle(p) && <span className="block truncate text-[12px] text-muted-foreground">{subtitle(p)}</span>}
              </span>
              {selectedId === p.id && <Check className="size-4 shrink-0 text-brand-cyan" />}
            </button>
          </li>
        ))}
        {matches.length > shown.length && <li className="px-2.5 py-1.5 text-[12px] text-muted-foreground">{L.more(matches.length - shown.length)}</li>}
        {shown.length === 0 && !canCreate && <li className="px-2.5 py-3 text-[13px] text-muted-foreground">{L.empty}</li>}
        {canCreate && (
          <li id={`${ids}-row-${shown.length}`} data-row role="option" aria-selected={active === shown.length}>
            <button
              type="button"
              onMouseEnter={() => setActive(shown.length)}
              onClick={() => setCreating(true)}
              className={cn("flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-brand-lavender outline-none", active === shown.length ? "bg-brand-violet/10" : "hover:bg-brand-violet/[0.06]")}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-violet/15 ring-1 ring-inset ring-brand-violet/25">
                <Plus className="size-4" />
              </span>
              <span className="min-w-0 truncate">{L.create(name)}</span>
            </button>
          </li>
        )}
        {canLabel && (
          <li id={`${ids}-row-${labelRow}`} data-row role="option" aria-selected={active === labelRow}>
            <button
              type="button"
              onMouseEnter={() => setActive(labelRow)}
              onClick={() => onLabel?.(name)}
              className={cn("flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none", active === labelRow ? "bg-accent" : "hover:bg-accent/50")}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted ring-1 ring-inset ring-border">
                <Tag className="size-3.5 text-muted-foreground" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] text-foreground">{L.labelOnly(name)}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{L.labelOnlyHint}</span>
              </span>
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
