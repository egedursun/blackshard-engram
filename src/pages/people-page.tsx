import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Contact, Plus, UserPlus, X } from "lucide-react";

import { api, type AnecdoteDto, type Photo, type PersonRecord, type Profile, type VcardResult } from "@/lib/api";
import { anecdoteAdapter } from "@/lib/entries";
import { compareMemories, parseWhen, resolveWhen, spanContext, whenLabel, whenTitle } from "@/lib/memory-when";
import { anecdoteText, compareNames, digits, fold, matchesQuery, personHaystack, photoOf } from "@/lib/people";
import { prefs } from "@/lib/utils";
import { t } from "@/i18n";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { usePaged } from "@/lib/use-paged";
import { EntryEditor } from "@/components/entry/entry-editor";
import { entryDraftPrefix, useEntryDrafts } from "@/components/entry/drafts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AddMenu } from "@/components/ui/add-menu";
import { Pagination } from "@/components/ui/pagination";
import { ListToolbar } from "@/components/list-toolbar";
import { Section } from "@/components/ui/section";
import { SubTabs } from "@/components/ui/sub-tabs";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { SplitPage, FadeScroll } from "@/components/layout/page";
import { PersonAvatar } from "@/components/people/person-avatar";
import { PersonForm } from "@/components/people/person-form";
import { PersonSearch } from "@/components/people/person-search";
import { VcardImportDialog } from "@/components/people/vcard-import-dialog";
import { AnecdoteDialog } from "@/components/people/anecdote-dialog";
import { ConfirmDialog } from "@/components/writing-editor/editor-dialogs";

import { useToday } from "./memories/dates";
import { WhenDialog } from "./memories/when-dialog";
import { AnecdoteList, PersonList } from "./people/lists";
import { useMedia } from "@/lib/media-context";
import { NoResults } from "@/components/ui/no-results";
import { cn } from "@/lib/utils";

export type PeopleTab = "people" | "anecdotes";
type PersonFilter = "all" | "anecdotes" | "talked" | "photo" | "noRelation";
type PersonSort = "name" | "recentTalk" | "anecdotes" | "added";
type AnecdoteSort = "newest" | "oldest" | "added";

const NEW = "new";
const PAGE = 40;
const PERSON_FILTERS: PersonFilter[] = ["all", "anecdotes", "talked", "photo", "noRelation"];
const PERSON_SORTS: PersonSort[] = ["name", "recentTalk", "anecdotes", "added"];
const ANECDOTE_SORTS: AnecdoteSort[] = ["newest", "oldest", "added"];
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);
const isSelection = (v: unknown): v is string => v === NEW || isId(v);
const isTab = (v: unknown): v is PeopleTab => v === "people" || v === "anecdotes";
const newId = () => crypto.randomUUID().replace(/-/g, "");

interface PeopleView {
  query: string;
  filter: PersonFilter;
  sort: PersonSort;
}

interface AnecdoteView {
  query: string;
  teller: string;
  sort: AnecdoteSort;
}

interface Pending {
  id: string;
  when: string;
  teller: string | null;
}

function loadJson<T>(key: string, fallback: T, valid: (v: Partial<T>) => T): T {
  try {
    const raw = prefs.get(key);
    return raw ? valid(JSON.parse(raw) as Partial<T>) : fallback;
  } catch {
    return fallback;
  }
}

const isPending = (v: unknown): v is Pending =>
  typeof v === "object" && v !== null && isId((v as Pending).id) && typeof (v as Pending).when === "string" && parseWhen((v as Pending).when) !== null && ((v as Pending).teller === null || isId((v as Pending).teller));

interface Props {
  profile: Profile;
  modelReady: boolean;
  people: PersonRecord[];
  anecdotes: AnecdoteDto[];
  loaded: boolean;
  photos: Photo[];
  focus?: { tab: PeopleTab; id?: string; teller?: string };
  onPersonSaved: (person: PersonRecord) => void;
  onPersonDeleted: (id: string) => void;
  onPeopleReload: () => void;
  onAnecdoteChange: (id: string, dto: AnecdoteDto | null) => void;
  onBusyChange: (busy: boolean) => void;
  onOpenAccount: () => void;
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
}

export function PeoplePage({
  profile,
  modelReady,
  people,
  anecdotes,
  loaded,
  photos,
  focus,
  onPersonSaved,
  onPersonDeleted,
  onPeopleReload,
  onAnecdoteChange,
  onBusyChange,
  onOpenAccount,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
}: Props) {
  const P = t.people;
  const profileId = profile.id;
  const birthDate = profile.birthDate;
  const today = useToday();
  const [tab, setTab] = usePersistentState<PeopleTab>(`blackshard.people.tab.${profileId}`, "people", isTab);
  const [personId, setPersonId] = usePersistentState<string>(`blackshard.people.selected.${profileId}`, NEW, isSelection);
  const [anecdoteId, setAnecdoteId] = usePersistentState<string>(`blackshard.anecdotes.selected.${profileId}`, NEW, isSelection);
  const [initialPending] = useState<Pending>(() => ({ id: newId(), when: today, teller: null }));
  const [pending, setPending] = usePersistentState<Pending>(`blackshard.anecdotes.pending.${profileId}`, initialPending, isPending);
  const peopleViewKey = `blackshard.people.view.${profileId}`;
  const anecdoteViewKey = `blackshard.anecdotes.view.${profileId}`;
  const [peopleView, setPeopleView] = useState<PeopleView>(() =>
    loadJson<PeopleView>(peopleViewKey, { query: "", filter: "all", sort: "name" }, (v) => ({
      query: typeof v.query === "string" ? v.query : "",
      filter: PERSON_FILTERS.includes(v.filter as PersonFilter) ? (v.filter as PersonFilter) : "all",
      sort: PERSON_SORTS.includes(v.sort as PersonSort) ? (v.sort as PersonSort) : "name",
    })),
  );
  const [anecdoteView, setAnecdoteView] = useState<AnecdoteView>(() =>
    loadJson<AnecdoteView>(anecdoteViewKey, { query: "", teller: "", sort: "newest" }, (v) => ({
      query: typeof v.query === "string" ? v.query : "",
      teller: typeof v.teller === "string" ? v.teller : "",
      sort: ANECDOTE_SORTS.includes(v.sort as AnecdoteSort) ? (v.sort as AnecdoteSort) : "newest",
    })),
  );
  const [editorBusy, setEditorBusy] = useState(false);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [importing, setImporting] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [editingWhen, setEditingWhen] = useState(false);
  const [changingTeller, setChangingTeller] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [tellerError, setTellerError] = useState<string | null>(null);
  const [deletingPerson, setDeletingPerson] = useState<PersonRecord | null>(null);
  const [deletingAnecdote, setDeletingAnecdote] = useState<AnecdoteDto | null>(null);
  const mediaStore = useMedia();
  const [actionError, setActionError] = useState<string | null>(null);
  const peopleScroll = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.people`);
  const anecdoteScroll = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.anecdotes`);
  const draftPrefix = entryDraftPrefix(profileId, "anecdote");
  const drafts = useEntryDrafts(draftPrefix);
  const busy = editorBusy || formDirty;

  useEffect(() => prefs.set(peopleViewKey, JSON.stringify(peopleView)), [peopleView, peopleViewKey]);
  useEffect(() => prefs.set(anecdoteViewKey, JSON.stringify(anecdoteView)), [anecdoteView, anecdoteViewKey]);
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const personPhotos = useMemo(() => photoOf(photos, "person"), [photos]);
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const anecdotesById = useMemo(() => new Map(anecdotes.map((a) => [a.id, a])), [anecdotes]);

  useEffect(() => {
    if (!focus) return;
    setTab(focus.tab);
    if (focus.tab === "people" && focus.id) setPersonId(focus.id);
    if (focus.tab === "anecdotes") {
      if (focus.id) setAnecdoteId(focus.id);
      else if (focus.teller) {
        startAnecdote(focus.teller);
      }
    }
  }, [focus]);

  useEffect(() => {
    if (loaded && personId !== NEW && !peopleById.has(personId)) setPersonId(NEW);
  }, [loaded, personId, peopleById, setPersonId]);


  useEffect(() => {
    if (!loaded) return;
    if (anecdoteId === NEW && anecdotesById.has(pending.id)) setAnecdoteId(pending.id);
    else if (anecdoteId !== NEW && !anecdotesById.has(anecdoteId)) setAnecdoteId(NEW);
  }, [loaded, anecdoteId, pending.id, anecdotesById, setAnecdoteId]);

  useEffect(() => {
    if (loaded && pending.teller && !peopleById.has(pending.teller)) setPending({ ...pending, teller: null });
  }, [loaded, pending, peopleById, setPending]);

  const peopleIndex = useMemo(() => people.map((p) => ({ p, hay: personHaystack(p), num: p.contacts.map((c) => digits(c.value)).join(" ") })), [people]);
  const filteredPeople = useMemo(() => {
    const found = peopleIndex
      .filter(({ p, hay, num }) => {
        if (peopleView.filter === "anecdotes" && p.anecdotes === 0) return false;
        if (peopleView.filter === "talked" && p.experiences === 0) return false;
        if (peopleView.filter === "photo" && !personPhotos.has(p.id)) return false;
        if (peopleView.filter === "noRelation" && p.relation) return false;
        return matchesQuery(hay, num, peopleView.query);
      })
      .map((x) => x.p);
    const byName = (a: PersonRecord, b: PersonRecord) => compareNames(a.name, b.name) || a.createdAt - b.createdAt;
    switch (peopleView.sort) {
      case "recentTalk":
        return found.sort((a, b) => (b.lastTalked ?? "").localeCompare(a.lastTalked ?? "") || byName(a, b));
      case "anecdotes":
        return found.sort((a, b) => b.anecdotes - a.anecdotes || byName(a, b));
      case "added":
        return found.sort((a, b) => b.createdAt - a.createdAt);
      default:
        return found.sort(byName);
    }
  }, [peopleIndex, peopleView, personPhotos]);
  const opened = useRef(false);
  useEffect(() => {
    if (!loaded || opened.current) return;
    opened.current = true;
    if (personId === NEW && !focus && filteredPeople.length > 0) setPersonId(filteredPeople[0].id);
  }, [loaded, personId, focus, filteredPeople, setPersonId]);

  const tellers = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of anecdotes) map.set(a.teller.personId ?? `name:${a.teller.name}`, a.teller.name);
    return [...map.entries()].sort((a, b) => compareNames(a[1], b[1]));
  }, [anecdotes]);

  const filteredAnecdotes = useMemo(() => {
    const words = fold(anecdoteView.query);
    const found = anecdotes.filter((a) => {
      const key = a.teller.personId ?? `name:${a.teller.name}`;
      if (anecdoteView.teller && key !== anecdoteView.teller) return false;
      if (!words.trim()) return true;
      const hay = fold(`${a.teller.name} ${whenLabel(a.when)} ${a.dateFrom} ${anecdoteText(a)}`);
      return words.split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
    });
    switch (anecdoteView.sort) {
      case "oldest":
        return found.sort(compareMemories);
      case "added":
        return found.sort((a, b) => b.createdAt - a.createdAt);
      default:
        return found.sort((a, b) => compareMemories(b, a));
    }
  }, [anecdotes, anecdoteView]);

  const pagedPeople = usePaged(filteredPeople, PAGE, filteredPeople.findIndex((p) => p.id === personId), JSON.stringify(peopleView));
  const pagedAnecdotes = usePaged(filteredAnecdotes, PAGE, filteredAnecdotes.findIndex((a) => a.id === anecdoteId), JSON.stringify(anecdoteView));

  const currentPerson = personId === NEW ? null : (peopleById.get(personId) ?? null);
  const currentAnecdote = anecdoteId === NEW ? undefined : anecdotesById.get(anecdoteId);
  const editorId = currentAnecdote?.id ?? pending.id;
  const when = currentAnecdote?.when ?? pending.when;
  const tellerId = currentAnecdote ? currentAnecdote.teller.personId : pending.teller;
  const tellerName = currentAnecdote ? currentAnecdote.teller.name : pending.teller ? (peopleById.get(pending.teller)?.name ?? "") : "";
  const whenRef = useRef(when);
  whenRef.current = when;
  const tellerRef = useRef(tellerId);
  tellerRef.current = tellerId;
  const adapter = useMemo(() => anecdoteAdapter(editorId, () => whenRef.current, () => tellerRef.current), [editorId]);
  const span = useMemo(() => {
    if (currentAnecdote) return { from: currentAnecdote.dateFrom, to: currentAnecdote.dateTo };
    return (birthDate ? resolveWhen(pending.when, birthDate, today).span : null) ?? { from: today, to: today };
  }, [currentAnecdote, pending.when, birthDate, today]);

  const handleEditorBusy = useCallback((next: boolean) => setEditorBusy(next), []);
  const handleAnecdote = useCallback((dto: AnecdoteDto | null) => onAnecdoteChange(editorId, dto), [onAnecdoteChange, editorId]);
  const anecdotePhotos = useMemo(() => photos.filter((p) => p.ownerKind === "anecdote" && p.ownerKey === editorId), [photos, editorId]);

  function startPerson() {
    setPersonId(NEW);
    setTab("people");
  }

  function startAnecdote(teller: string | null) {
    setPending(anecdotesById.has(pending.id) ? { id: newId(), when: today, teller } : { ...pending, teller: teller ?? pending.teller });
    setAnecdoteId(NEW);
    setChangingTeller(false);
    setTab("anecdotes");
  }

  async function pickTeller(person: PersonRecord) {
    setChangingTeller(false);
    setTellerError(null);
    if (currentAnecdote) {
      try {
        onAnecdoteChange(currentAnecdote.id, await api.anecdoteSetTeller(currentAnecdote.id, person.id));
        onPeopleReload();
      } catch (err) {
        setTellerError(err instanceof Error ? err.message : String(err));
      }
    } else {
      setPending({ ...pending, teller: person.id });
    }
  }

  async function applyWhen(spec: string) {
    if (currentAnecdote) onAnecdoteChange(currentAnecdote.id, await api.anecdoteSetWhen(currentAnecdote.id, spec));
    else setPending({ ...pending, when: spec });
  }

  async function deletePerson(person: PersonRecord) {
    setActionError(null);
    try {
      await api.personDelete(person.id);
      const photo = personPhotos.get(person.id);
      if (photo) onPhotoRemoved(photo.id);
      onPersonDeleted(person.id);
      if (personId === person.id) setPersonId(NEW);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  async function deleteAnecdote(anecdote: AnecdoteDto) {
    setActionError(null);
    try {
      await api.anecdoteDelete(anecdote.id);
      photos.filter((p) => p.ownerKind === "anecdote" && p.ownerKey === anecdote.id).forEach((p) => onPhotoRemoved(p.id));
      mediaStore.removeOwner("anecdote", anecdote.id);
      onAnecdoteChange(anecdote.id, null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }

  function imported(result: VcardResult) {
    setNotice(t.people.vcard.done(result.created, result.merged, result.photos));
    onPeopleReload();
  }

  function handlePhoto(photo: Photo | null, replaced: Photo | undefined) {
    if (replaced) onPhotoRemoved(replaced.id);
    if (photo) onPhotoAdded(photo);
    onPeopleReload();
  }

  const peopleFiltersActive = peopleView.query.trim() !== "" || peopleView.filter !== "all";
  const anecdoteFiltersActive = anecdoteView.query.trim() !== "" || anecdoteView.teller !== "";
  const needsBirth = birthDate === null;
  const exact = parseWhen(when)?.precision === "day";
  const tellerPerson = tellerId ? peopleById.get(tellerId) : undefined;

  const tabs = (
    <SubTabs
      label={P.page.tabsLabel}
      value={tab}
      onChange={(next) => !busy && setTab(next)}
      disabled={busy}
      tabs={[
        { value: "people", label: P.page.tabs.people, count: people.length },
        { value: "anecdotes", label: P.page.tabs.anecdotes, count: anecdotes.length },
      ]}
    />
  );

  const peopleAside = (
    <>
      {tabs}
      <ListToolbar
        action={
          <AddMenu
            disabled={busy}
            active={personId === NEW}
            items={[
              { key: "person", icon: <UserPlus />, label: P.page.newPerson, onSelect: startPerson, opensDetail: true },
              { key: "contacts", icon: <Contact />, label: P.page.importContacts, note: P.page.importContactsNote, onSelect: () => setImporting(true) },
            ]}
          />
        }
        query={peopleView.query}
        onQueryChange={(query) => setPeopleView((v) => ({ ...v, query }))}
        placeholder={P.list.searchPeople}
        searchLabel={P.list.searchPeopleLabel}
        sort={{ value: peopleView.sort, options: PERSON_SORTS.map((k) => ({ key: k, label: P.list.sorts[k] })), onChange: (sort) => setPeopleView((v) => ({ ...v, sort })), label: P.list.sortLabel }}
        filters={{
          active: peopleView.filter !== "all" ? 1 : 0,
          children: (
            <Select aria-label={P.list.filterLabel} value={peopleView.filter} onChange={(e) => setPeopleView((v) => ({ ...v, filter: e.target.value as PersonFilter }))} className="h-9 text-[13px]">
              {PERSON_FILTERS.map((k) => (
                <option key={k} value={k}>
                  {P.list.filters[k]}
                </option>
              ))}
            </Select>
          ),
        }}
        status={peopleFiltersActive ? P.list.countFiltered(filteredPeople.length, people.length) : P.list.count(people.length)}
        onClear={peopleView.filter !== "all" ? () => setPeopleView((v) => ({ ...v, filter: "all" })) : null}
      />
      <FadeScroll ref={peopleScroll} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
        {filteredPeople.length === 0 && peopleFiltersActive ? (
          <NoResults compact noun={t.common.nouns.person} total={people.length} filtered={peopleView.filter !== "all"} onClear={() => setPeopleView((v) => ({ ...v, query: "", filter: "all" }))} />
        ) : filteredPeople.length === 0 ? (
          <Text variant="small" className="py-8 text-center">
            {P.list.emptyPeople}
          </Text>
        ) : (
          <PersonList people={pagedPeople.visible} photos={personPhotos} selectedId={personId} busy={busy} onSelect={setPersonId} onAddAnecdote={(id) => startAnecdote(id)} onDelete={setDeletingPerson} />
        )}
      </FadeScroll>
      {pagedPeople.pageCount > 1 && (
        <Pagination
          page={pagedPeople.page}
          pageCount={pagedPeople.pageCount}
          onPageChange={(next) => {
            pagedPeople.setPage(next);
            peopleScroll.current?.scrollTo({ top: 0 });
          }}
          className="shrink-0 border-t border-border/60 pt-2"
        />
      )}
    </>
  );

  const anecdoteAside = (
    <>
      {tabs}
      <ListToolbar
        action={
          <Button variant="outline" onClick={() => setQuickOpen(true)} disabled={busy || needsBirth} aria-pressed={anecdoteId === NEW} aria-label={`${t.common.add} · ${P.page.addAnecdote}`} title={P.page.addAnecdote} className={cn("shrink-0", anecdoteId === NEW && "bg-accent ring-brand-violet/40")}>
            <Plus /> {t.common.add}
          </Button>
        }
        query={anecdoteView.query}
        onQueryChange={(query) => setAnecdoteView((v) => ({ ...v, query }))}
        placeholder={P.list.searchAnecdotes}
        searchLabel={P.list.searchAnecdotesLabel}
        sort={{ value: anecdoteView.sort, options: ANECDOTE_SORTS.map((k) => ({ key: k, label: P.list.anecdoteSorts[k] })), onChange: (sort) => setAnecdoteView((v) => ({ ...v, sort })), label: P.list.sortLabel }}
        filters={{
          active: anecdoteView.teller ? 1 : 0,
          children: (
            <Select aria-label={P.list.filterLabel} value={anecdoteView.teller} onChange={(e) => setAnecdoteView((v) => ({ ...v, teller: e.target.value }))} className="h-9 text-[13px]">
              <option value="">{P.list.anecdoteFilterAll}</option>
              {tellers.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          ),
        }}
        status={anecdoteFiltersActive ? P.list.anecdoteCountFiltered(filteredAnecdotes.length, anecdotes.length) : P.list.anecdoteCount(anecdotes.length)}
        onClear={anecdoteView.teller !== "" ? () => setAnecdoteView((v) => ({ ...v, teller: "" })) : null}
      />
      <FadeScroll ref={anecdoteScroll} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
        {filteredAnecdotes.length === 0 && anecdoteFiltersActive ? (
          <NoResults compact noun={t.common.nouns.anecdote} total={anecdotes.length} filtered={anecdoteView.teller !== ""} onClear={() => setAnecdoteView((v) => ({ ...v, query: "", teller: "" }))} />
        ) : filteredAnecdotes.length === 0 ? (
          <Text variant="small" className="py-8 text-center">
            {P.list.emptyAnecdotes}
          </Text>
        ) : (
          <AnecdoteList anecdotes={pagedAnecdotes.visible} photos={personPhotos} selectedId={editorId} busy={busy} drafts={drafts} onSelect={setAnecdoteId} onDelete={setDeletingAnecdote} />
        )}
      </FadeScroll>
      {pagedAnecdotes.pageCount > 1 && (
        <Pagination
          page={pagedAnecdotes.page}
          pageCount={pagedAnecdotes.pageCount}
          onPageChange={(next) => {
            pagedAnecdotes.setPage(next);
            anecdoteScroll.current?.scrollTo({ top: 0 });
          }}
          className="shrink-0 border-t border-border/60 pt-2"
        />
      )}
    </>
  );

  const caption = [
    currentAnecdote ? null : P.page.newAnecdote,
    !exact && birthDate ? spanContext(when, span, birthDate) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const anecdoteMain = needsBirth ? (
    <Section title={t.memories.page.noBirthTitle} description={t.memories.page.noBirthDescription}>
      <div className="flex flex-col items-start gap-4">
        <Text variant="small">{t.memories.page.noBirthBody}</Text>
        <Button variant="secondary" size="sm" onClick={onOpenAccount}>
          {t.memories.page.goToAccount}
        </Button>
      </div>
    </Section>
  ) : (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-5 pt-2">
        <div className="min-w-0 space-y-2">
          <Text variant="caption" className="tabular-nums">
            {caption}
          </Text>
          <Text as="h2" variant="question">
            {whenTitle(when)}
          </Text>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditingWhen(true)} disabled={editorBusy} className="gap-2">
          <CalendarDays className="text-brand-cyan" /> {t.memories.page.changeWhen}
        </Button>
      </header>

      {tellerName && !changingTeller ? (
        <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-r from-brand-violet/[0.09] via-brand-violet/[0.03] to-transparent px-4 py-3.5 ring-1 ring-inset ring-brand-violet/20">
          <button
            type="button"
            onClick={() => tellerId && peopleById.has(tellerId) && !editorBusy && (setPersonId(tellerId), setTab("people"))}
            disabled={!tellerId || !peopleById.has(tellerId) || editorBusy}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
          >
            <PersonAvatar id={tellerId ?? tellerName} name={tellerName} photo={tellerId ? personPhotos.get(tellerId) : undefined} className="size-12 rounded-xl" />
            <span className="min-w-0">
              <span className="block text-[11.5px] font-medium tracking-wide text-brand-lavender uppercase">{P.anecdote.teller}</span>
              <span className="block truncate text-[15px] font-medium text-foreground">{tellerId ? tellerName : P.anecdote.tellerRemoved(tellerName)}</span>
              {tellerPerson?.relation && <span className="block truncate text-[12.5px] text-muted-foreground">{tellerPerson.relation}</span>}
            </span>
          </button>
          <Button variant="outline" size="sm" onClick={() => setChangingTeller(true)} disabled={editorBusy} className="shrink-0">
            {P.anecdote.changeTeller}
          </Button>
        </div>
      ) : (
        <section className="space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Text as="h3" variant="h3">
                {P.anecdote.who}
              </Text>
              <Text variant="caption">{P.anecdote.whoHint}</Text>
            </div>
            {changingTeller && (
              <Button variant="ghost" size="sm" onClick={() => setChangingTeller(false)}>
                <X /> {t.common.cancel}
              </Button>
            )}
          </div>
          <PersonSearch autoFocus people={people} photos={personPhotos} selectedId={tellerId} onPick={(p) => void pickTeller(p)} onCreated={onPersonSaved} />
        </section>
      )}
      {tellerError && <p className="text-[12px] text-destructive">{tellerError}</p>}

      {tellerName ? (
        <EntryEditor
          key={editorId}
          entry={currentAnecdote}
          adapter={adapter}
          draftKey={`${draftPrefix}${editorId}`}
          modelReady={modelReady}
          onChange={handleAnecdote}
          onBusyChange={handleEditorBusy}
          owner={{ kind: "anecdote", key: editorId }}
          photos={anecdotePhotos}
          onPhotoAdded={onPhotoAdded}
          onPhotoUpdated={onPhotoUpdated}
          onPhotoRemoved={onPhotoRemoved}
          labels={P.anecdote.entry}
        />
      ) : null}
      {birthDate && <WhenDialog open={editingWhen} onOpenChange={setEditingWhen} value={when} birthDate={birthDate} today={today} onSubmit={applyWhen} />}
    </div>
  );

  return (
    <SplitPage
      title={P.page.title}
      description={P.page.description}
      mainKey={tab === "people" ? `p:${personId}` : `a:${editorId}`}
      banner={
        notice || actionError ? (
          <Alert tone={actionError ? "destructive" : "success"} onDismiss={() => (actionError ? setActionError(null) : setNotice(null))}>
            {actionError ?? notice}
          </Alert>
        ) : undefined
      }
      aside={tab === "people" ? peopleAside : anecdoteAside}
      footer={tab === "people" ? <div ref={setDock} /> : undefined}
    >
      {tab === "people" ? (
        <PersonForm
          dock={dock}
          key={currentPerson?.id ?? NEW}
          person={currentPerson}
          photo={currentPerson ? personPhotos.get(currentPerson.id) : undefined}
          anecdotes={anecdotes}
          onSaved={(saved) => {
            onPersonSaved(saved);
            setPersonId(saved.id);
          }}
          onDeleted={(id) => {
            const photo = personPhotos.get(id);
            if (photo) onPhotoRemoved(photo.id);
            onPersonDeleted(id);
            setPersonId(NEW);
          }}
          onPhotoChanged={handlePhoto}
          onOpenAnecdote={(id) => {
            setAnecdoteId(id);
            setTab("anecdotes");
          }}
          onAddAnecdote={(id) => startAnecdote(id)}
          onDirtyChange={setFormDirty}
          onPhotoError={setActionError}
        />
      ) : (
        anecdoteMain
      )}
      <ConfirmDialog
        open={deletingPerson !== null}
        onOpenChange={(open) => !open && setDeletingPerson(null)}
        title={P.form.deleteConfirmTitle(deletingPerson?.name ?? "")}
        body={P.form.deleteBody}
        confirmLabel={P.form.deleteConfirm}
        onConfirm={() => deletingPerson && void deletePerson(deletingPerson)}
      />
      <ConfirmDialog
        open={deletingAnecdote !== null}
        onOpenChange={(open) => !open && setDeletingAnecdote(null)}
        title={P.anecdote.deleteConfirmTitle}
        body={P.anecdote.deleteConfirmBody}
        confirmLabel={P.form.deleteConfirm}
        onConfirm={() => deletingAnecdote && void deleteAnecdote(deletingAnecdote)}
      />
      <VcardImportDialog open={importing} onOpenChange={setImporting} onImported={imported} />
      <AnecdoteDialog open={quickOpen} onOpenChange={setQuickOpen} people={people} photos={personPhotos} onCreated={onPersonSaved} onPicked={(person) => startAnecdote(person.id)} />
    </SplitPage>
  );
}
