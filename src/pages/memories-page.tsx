import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";

import { api, type MemoryDto, type Photo, type Profile } from "@/lib/api";
import { memoryAdapter } from "@/lib/entries";
import { formatMemoryDate } from "@/lib/format";
import { compareMemories, overlaps, parseWhen, resolveWhen, spanContext, whenLabel, whenTitle, type Span } from "@/lib/memory-when";
import { cn, prefs } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { EntryEditor } from "@/components/entry/entry-editor";
import { entryDraftPrefix, useEntryDrafts } from "@/components/entry/drafts";
import { DraftDot } from "@/components/draft-badge";
import { STATUS_STYLE } from "@/components/question-sidebar";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { OpensDetail, SplitPage, FadeScroll } from "@/components/layout/page";
import { ListToolbar } from "@/components/list-toolbar";
import { usePaged } from "@/lib/use-paged";
import { Pagination } from "@/components/ui/pagination";

import { isIsoDate, lifeYear, parseDay, useToday } from "./memories/dates";
import { MemoryList } from "./memories/memory-list";
import { WhenDialog } from "./memories/when-dialog";
import { NoResults } from "@/components/ui/no-results";

type SortKey = "newest" | "oldest";
const SORT_KEYS: SortKey[] = ["newest", "oldest"];
const sorts = (): { key: SortKey; label: string }[] => SORT_KEYS.map((key) => ({ key, label: t.memories.sorts[key] }));
const NEW = "new";

interface ViewState {
  query: string;
  from: string;
  to: string;
  sort: SortKey;
}

interface Pending {
  id: string;
  when: string;
}

const DEFAULT_VIEW: ViewState = { query: "", from: "", to: "", sort: "newest" };
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);
const isSelection = (v: unknown): v is string => v === NEW || isId(v);
const isPending = (v: unknown): v is Pending =>
  typeof v === "object" && v !== null && isId((v as Pending).id) && typeof (v as Pending).when === "string" && parseWhen((v as Pending).when) !== null;
const newId = () => crypto.randomUUID().replace(/-/g, "");

function loadView(key: string): ViewState {
  try {
    const raw = prefs.get(key);
    if (!raw) return DEFAULT_VIEW;
    const v = JSON.parse(raw) as Partial<ViewState>;
    return {
      query: typeof v.query === "string" ? v.query : "",
      from: isIsoDate(v.from) ? v.from : "",
      to: isIsoDate(v.to) ? v.to : "",
      sort: SORT_KEYS.some((k) => k === v.sort) ? (v.sort as SortKey) : "newest",
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

interface Props {
  profile: Profile;
  modelReady: boolean;
  initialId?: string;
  onOpenAccount: () => void;
  memories: MemoryDto[];
  onMemoryChange: (id: string, dto: MemoryDto | null) => void;
  photos: Photo[];
  onBusyChange: (busy: boolean) => void;
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
}

export function MemoriesPage({
  profile,
  modelReady,
  initialId,
  onOpenAccount,
  memories,
  onMemoryChange,
  photos,
  onBusyChange,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
}: Props) {
  const profileId = profile.id;
  const today = useToday();
  const viewKey = `blackshard.memories.view.${profileId}`;
  const listScrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.memories`);
  const [view, setView] = useState<ViewState>(() => loadView(viewKey));
  const [selected, setSelected] = usePersistentState<string>(`blackshard.memories.selected.${profileId}`, NEW, isSelection);
  const [initialPending] = useState<Pending>(() => ({ id: newId(), when: today }));
  const [pending, setPending] = usePersistentState<Pending>(`blackshard.memories.pending.${profileId}`, initialPending, isPending);
  const birthDate = profile.birthDate;
  const [busy, setBusy] = useState(false);
  const [editingWhen, setEditingWhen] = useState(false);
  const draftPrefix = entryDraftPrefix(profileId, "memory");
  const drafts = useEntryDrafts(draftPrefix);
  const weekday = useMemo(() => new Intl.DateTimeFormat(locale(), { weekday: "long" }), []);

  useEffect(() => {
    prefs.set(viewKey, JSON.stringify(view));
  }, [view, viewKey]);

  const byId = useMemo(() => new Map(memories.map((m) => [m.id, m])), [memories]);
  const current = selected === NEW ? undefined : byId.get(selected);
  const isNew = current === undefined;
  const editorId = current?.id ?? pending.id;

  useEffect(() => {
    if (initialId && byId.has(initialId)) setSelected(initialId);
  }, [initialId, byId, setSelected]);

  useEffect(() => {
    if (selected === NEW && byId.has(pending.id)) setSelected(pending.id);
    else if (selected !== NEW && !byId.has(selected)) setSelected(NEW);
  }, [selected, pending.id, byId, setSelected]);

  useEffect(() => {
    if (current || !birthDate || byId.has(pending.id)) return;
    if (resolveWhen(pending.when, birthDate, today).problem) setPending({ ...pending, when: today });
  }, [current, birthDate, today, pending, byId, setPending]);

  const when = current?.when ?? pending.when;
  const span: Span = useMemo(() => {
    if (current) return { from: current.dateFrom, to: current.dateTo };
    return (birthDate ? resolveWhen(pending.when, birthDate, today).span : null) ?? { from: today, to: today };
  }, [current, pending.when, birthDate, today]);
  const exact = parseWhen(when)?.precision === "day";

  const whenRef = useRef(when);
  whenRef.current = when;
  const adapter = useMemo(() => memoryAdapter(editorId, () => whenRef.current), [editorId]);

  const handleBusy = useCallback(
    (next: boolean) => {
      setBusy(next);
      onBusyChange(next);
    },
    [onBusyChange],
  );

  const handleChange = useCallback((dto: MemoryDto | null) => onMemoryChange(editorId, dto), [onMemoryChange, editorId]);

  const startNew = useCallback(() => {
    if (byId.has(pending.id)) setPending({ id: newId(), when: today });
    setSelected(NEW);
  }, [byId, pending.id, today, setPending, setSelected]);

  async function applyWhen(spec: string) {
    if (current) {
      onMemoryChange(current.id, await api.memorySetWhen(current.id, spec));
    } else {
      setPending({ ...pending, when: spec });
    }
  }

  const entryPhotos = useMemo(() => photos.filter((p) => p.ownerKind === "memory" && p.ownerKey === editorId), [photos, editorId]);

  const filtered = useMemo(() => {
    const q = view.query.trim().toLocaleLowerCase(locale());
    const result = memories.filter((m) => {
      if (!overlaps(m, view.from, view.to)) return false;
      if (q) {
        const text = (m.editedText ?? m.rawText ?? "").toLocaleLowerCase(locale());
        const label = whenLabel(m.when).toLocaleLowerCase(locale());
        return text.includes(q) || label.includes(q) || m.when.includes(q) || m.dateFrom.includes(q);
      }
      return true;
    });
    return result.sort((a, b) => (view.sort === "newest" ? compareMemories(b, a) : compareMemories(a, b)));
  }, [memories, view]);

  const chronological = useMemo(() => {
    const pool = current && !filtered.includes(current) ? memories : filtered;
    return [...pool].sort(compareMemories);
  }, [filtered, memories, current]);
  const position = current ? chronological.indexOf(current) : -1;
  const earlier = position > 0 ? chronological[position - 1] : undefined;
  const later = position >= 0 && position < chronological.length - 1 ? chronological[position + 1] : undefined;

  const paged = usePaged(filtered, 40, filtered.findIndex((m) => m.id === selected), JSON.stringify(view));
  const filtersActive = view.query.trim() !== "" || view.from !== "" || view.to !== "";
  const pendingDraft = drafts.has(pending.id) && !byId.has(pending.id);

  function patchView(patch: Partial<ViewState>) {
    setView((prev) => ({ ...prev, ...patch }));
  }

  const needsBirth = birthDate === null;
  const caption = (
    exact
      ? [
          isNew ? t.memories.page.newMemory : null,
          span.from === today ? t.memories.page.today : null,
          weekday.format(parseDay(span.from)),
          birthDate && lifeYear(birthDate, span.from) > 0 ? t.memories.page.lifeYear(lifeYear(birthDate, span.from)) : null,
        ]
      : [isNew ? t.memories.page.newMemory : null, t.memories.page.approximate, spanContext(when, span, birthDate)]
  )
    .filter(Boolean)
    .join(" · ");

  return (
    <SplitPage
      title={t.memories.page.title}
      description={t.memories.page.description}
      mainKey={editorId}
      aside={
        <>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/40 px-3.5 py-2.5">
            <div className="min-w-0">
              <span className="block text-[11.5px] text-muted-foreground">{t.memories.page.birthDate}</span>
              <span className="block text-[14px] font-medium text-foreground tabular-nums">
                {birthDate ? formatMemoryDate(birthDate) : t.memories.page.notSet}
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={onOpenAccount} disabled={busy}>
              {t.memories.page.change}
            </Button>
          </div>

          <ListToolbar
            action={
              <OpensDetail><Button variant="outline" onClick={startNew} disabled={busy || needsBirth} aria-pressed={isNew} aria-label={`${t.common.add} · ${t.memories.page.newMemory}`} title={t.memories.page.newMemory} className={cn("relative shrink-0", isNew && "bg-accent ring-brand-violet/40")}>
                <Plus /> {t.common.add}
                {pendingDraft && <DraftDot label={t.questions.draft} />}
              </Button></OpensDetail>
            }
            query={view.query}
            onQueryChange={(v) => patchView({ query: v })}
            placeholder={t.memories.page.searchPlaceholder}
            searchLabel={t.memories.page.searchLabel}
            sort={{ value: view.sort, options: sorts(), onChange: (sort) => patchView({ sort }), label: t.memories.page.sort }}
            filters={{
              active: view.from || view.to ? 1 : 0,
              children: (
                <div className="grid grid-cols-2 gap-2">
                  <DateField label={t.memories.page.fromLabel} placeholder={t.memories.page.fromPlaceholder} value={view.from} onChange={(v) => patchView({ from: v })} min={birthDate ?? undefined} max={view.to || today} clearable />
                  <DateField label={t.memories.page.toLabel} placeholder={t.memories.page.toPlaceholder} value={view.to} onChange={(v) => patchView({ to: v })} min={view.from || birthDate || undefined} max={today} clearable align="right" />
                </div>
              ),
            }}
            status={filtersActive ? t.memories.page.countFiltered(filtered.length, memories.length) : t.memories.page.count(memories.length)}
            onClear={view.from !== "" || view.to !== "" ? () => setView((prev) => ({ ...prev, from: "", to: "" })) : null}
          />

          <FadeScroll ref={listScrollRef} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
            {filtered.length === 0 && filtersActive ? (
              <NoResults compact noun={t.common.nouns.memory} total={memories.length} filtered={view.from !== "" || view.to !== ""} onClear={() => setView((prev) => ({ ...prev, query: "", from: "", to: "" }))} />
            ) : filtered.length === 0 ? (
              <Text variant="small" className="py-8 text-center">
                {t.memories.page.empty}
              </Text>
            ) : (
              <MemoryList memories={paged.visible} selectedId={editorId} birthDate={birthDate} busy={busy} drafts={drafts} onSelect={setSelected} />
            )}
          </FadeScroll>
          {paged.pageCount > 1 && (
            <Pagination
              page={paged.page}
              pageCount={paged.pageCount}
              onPageChange={(next) => {
                paged.setPage(next);
                listScrollRef.current?.scrollTo({ top: 0 });
              }}
              className="shrink-0 border-t border-border/60 pt-2"
            />
          )}

          <div className="flex items-center gap-4 border-t border-border/60 pt-3">
            <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <span className={cn("size-2 rounded-full", STATUS_STYLE.recorded.dot)} />
              {STATUS_STYLE.recorded.label}
            </span>
            <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <span className={cn("size-2 rounded-full", STATUS_STYLE.edited.dot)} />
              {STATUS_STYLE.edited.label}
            </span>
          </div>
        </>
      }
    >
      <div className="space-y-7">
        <header className="flex flex-wrap items-end justify-between gap-5 pt-2">
          <div className="min-w-0 space-y-2">
            <Text variant="caption" className={cn("tabular-nums", !exact && "text-brand-lavender/90")}>
              {caption}
            </Text>
            <Text as="h2" variant="question">
              {whenTitle(when)}
            </Text>
          </div>
          <div className="flex items-center gap-1.5">
            {!isNew && (
              <Button
                variant="outline"
                size="icon"
                aria-label={t.memories.page.previousMemory}
                title={earlier ? `${t.memories.page.previousMemory} · ${whenLabel(earlier.when)}` : t.memories.page.previousMemory}
                onClick={() => earlier && setSelected(earlier.id)}
                disabled={busy || !earlier}
              >
                <ChevronLeft />
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setEditingWhen(true)} disabled={busy || needsBirth} className="gap-2">
              <CalendarDays className="text-brand-cyan" /> {t.memories.page.changeWhen}
            </Button>
            {!isNew && (
              <Button
                variant="outline"
                size="icon"
                aria-label={t.memories.page.nextMemory}
                title={later ? `${t.memories.page.nextMemory} · ${whenLabel(later.when)}` : t.memories.page.nextMemory}
                onClick={() => later && setSelected(later.id)}
                disabled={busy || !later}
              >
                <ChevronRight />
              </Button>
            )}
          </div>
        </header>

        {needsBirth ? (
          <Section title={t.memories.page.noBirthTitle} description={t.memories.page.noBirthDescription}>
            <div className="flex flex-col items-start gap-4">
              <Text variant="small">{t.memories.page.noBirthBody}</Text>
              <Button variant="secondary" size="sm" onClick={onOpenAccount}>
                {t.memories.page.goToAccount}
              </Button>
            </div>
          </Section>
        ) : (
          <EntryEditor
            key={editorId}
            entry={current}
            adapter={adapter}
            draftKey={`${draftPrefix}${editorId}`}
            modelReady={modelReady}
            onChange={handleChange}
            onBusyChange={handleBusy}
            owner={{ kind: "memory", key: editorId }}
            photos={entryPhotos}
            onPhotoAdded={onPhotoAdded}
            onPhotoUpdated={onPhotoUpdated}
            onPhotoRemoved={onPhotoRemoved}
            labels={t.memories.entry}
          />
        )}
      </div>
      {birthDate && (
        <WhenDialog open={editingWhen} onOpenChange={setEditingWhen} value={when} birthDate={birthDate} today={today} onSubmit={applyWhen} />
      )}
    </SplitPage>
  );
}
