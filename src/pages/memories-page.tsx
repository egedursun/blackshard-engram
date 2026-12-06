import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, ImagePlus, Plus, RotateCcw } from "lucide-react";

import { api, type MemoryDto, type Photo, type Profile } from "@/lib/api";
import { memoryAdapter } from "@/lib/entries";
import { formatMemoryDate } from "@/lib/format";
import { compareMemories, overlaps, parseWhen, resolveWhen, spanContext, whenLabel, type Span } from "@/lib/memory-when";
import { cn, prefs } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { EntryEditor } from "@/components/entry/entry-editor";
import { entryDraftPrefix, useEntryDrafts } from "@/components/entry/drafts";
import { DraftBadge } from "@/components/draft-badge";
import { STATUS_STYLE } from "@/components/question-sidebar";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Select } from "@/components/ui/select";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { SplitPage } from "@/components/layout/page";
import { SearchField } from "@/components/ui/search-field";
import { usePaged } from "@/lib/use-paged";
import { Pagination } from "@/components/ui/pagination";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { PhotoImage } from "@/components/photo-image";
import { AddPhotoMemoriesDialog } from "@/components/add-photo-memories-dialog";

import { isIsoDate, lifeYear, parseDay, useToday } from "./memories/dates";
import { MemoryList } from "./memories/memory-list";
import { WhenDialog } from "./memories/when-dialog";

type SortKey = "newest" | "oldest";
const SORT_KEYS: SortKey[] = ["newest", "oldest"];
const sorts = (): { key: SortKey; label: string }[] => SORT_KEYS.map((key) => ({ key, label: t.memories.sorts[key] }));
const NEW = "new";
const PERIOD_PHOTO_LIMIT = 24;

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
  const periodPhotos = useMemo(
    () =>
      photos
        .filter((p) => p.ownerKind === "standalone" && p.takenOn !== null && p.takenOn >= span.from && p.takenOn <= span.to)
        .sort((a, b) => (a.takenOn ?? "").localeCompare(b.takenOn ?? "") || a.createdAt - b.createdAt),
    [photos, span.from, span.to],
  );
  const shownPhotos = periodPhotos.slice(0, PERIOD_PHOTO_LIMIT);
  const [addingPhotos, setAddingPhotos] = useState(false);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);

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

          <Button
            variant={isNew ? "secondary" : "default"}
            onClick={startNew}
            disabled={busy || needsBirth}
            aria-pressed={isNew}
            className="relative w-full justify-center"
          >
            <Plus /> {t.memories.page.newMemory}
            {pendingDraft && <DraftBadge label={t.questions.draft} className="absolute right-2.5" />}
          </Button>

          <div className="space-y-3">
            <SearchField value={view.query} onChange={(v) => patchView({ query: v })} placeholder={t.memories.page.searchPlaceholder} label={t.memories.page.searchLabel} />

            <div className="grid grid-cols-2 gap-2">
              <DateField
                label={t.memories.page.fromLabel}
                placeholder={t.memories.page.fromPlaceholder}
                value={view.from}
                onChange={(v) => patchView({ from: v })}
                min={birthDate ?? undefined}
                max={view.to || today}
                clearable
              />
              <DateField
                label={t.memories.page.toLabel}
                placeholder={t.memories.page.toPlaceholder}
                value={view.to}
                onChange={(v) => patchView({ to: v })}
                min={view.from || birthDate || undefined}
                max={today}
                clearable
                align="right"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <Select
                aria-label={t.memories.page.sort}
                value={view.sort}
                onChange={(e) => patchView({ sort: e.target.value as SortKey })}
                className="h-9 w-36 text-[13px]"
              >
                {sorts().map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </Select>
              <div className="flex items-center gap-3">
                {filtersActive && (
                  <button
                    type="button"
                    onClick={() => setView((prev) => ({ ...prev, query: "", from: "", to: "" }))}
                    className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <RotateCcw className="size-3.5" /> {t.common.clear}
                  </button>
                )}
                <Text variant="caption" className="tabular-nums" aria-live="polite">
                  {t.memories.page.count(filtered.length)}
                </Text>
              </div>
            </div>
          </div>

          <div ref={listScrollRef} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
            {filtered.length === 0 ? (
              <Text variant="small" className="py-8 text-center">
                {filtersActive ? t.memories.page.noMatches : t.memories.page.empty}
              </Text>
            ) : (
              <MemoryList memories={paged.visible} selectedId={editorId} birthDate={birthDate} busy={busy} drafts={drafts} onSelect={setSelected} />
            )}
          </div>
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
              {whenLabel(when)}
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
        <Section
          title={exact ? t.memories.page.photoMemoriesTitle : t.memories.page.periodPhotoMemoriesTitle}
          description={exact ? t.memories.page.photoMemoriesDescription : t.memories.page.periodPhotoMemoriesDescription}
          actions={
            <Button variant="outline" size="sm" onClick={() => setAddingPhotos(true)} disabled={busy}>
              <ImagePlus /> {t.memories.page.addPhotoMemory}
            </Button>
          }
        >
          {periodPhotos.length === 0 ? (
            <Text variant="small">{exact ? t.memories.page.noPhotoMemories : t.memories.page.noPeriodPhotoMemories}</Text>
          ) : (
            <div className="space-y-3">
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {shownPhotos.map((p, i) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setPhotoIndex(i)}
                      title={p.caption ?? t.memories.page.noCaption}
                      className="group block aspect-square w-full cursor-pointer overflow-hidden rounded-xl ring-1 ring-inset ring-border/70 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <PhotoImage photo={p} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
                    </button>
                  </li>
                ))}
              </ul>
              {periodPhotos.length > shownPhotos.length && (
                <Text variant="caption">{t.memories.page.morePhotoMemories(periodPhotos.length - shownPhotos.length)}</Text>
              )}
            </div>
          )}
        </Section>
      </div>
      {birthDate && (
        <WhenDialog open={editingWhen} onOpenChange={setEditingWhen} value={when} birthDate={birthDate} today={today} onSubmit={applyWhen} />
      )}
      <PhotoLightbox
        photos={shownPhotos}
        index={photoIndex}
        onIndexChange={setPhotoIndex}
        onClose={() => setPhotoIndex(null)}
        birthDate={birthDate}
        onPhotoUpdated={onPhotoUpdated}
        onPhotoRemoved={(id: string) => {
          onPhotoRemoved(id);
          setPhotoIndex((i) => (i === null || shownPhotos.length <= 1 ? null : Math.min(i, shownPhotos.length - 2)));
        }}
      />
      <AddPhotoMemoriesDialog open={addingPhotos} onOpenChange={setAddingPhotos} birthDate={birthDate} defaultDate={span.from} onAdded={onPhotoAdded} />
    </SplitPage>
  );
}
