import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, RotateCcw } from "lucide-react";

import { type MemoryDto, type Photo, type Profile } from "@/lib/api";
import { memoryAdapter } from "@/lib/entries";
import { formatMemoryDate } from "@/lib/format";
import { cn, prefs } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { EntryEditor } from "@/components/entry/entry-editor";
import { entryDraftPrefix, useEntryDrafts } from "@/components/entry/drafts";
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

import { isIsoDate, lifeYear, parseDay, shiftDay, useToday } from "./memories/dates";
import { MemoryList } from "./memories/memory-list";

type SortKey = "newest" | "oldest";
const SORT_KEYS: SortKey[] = ["newest", "oldest"];
const sorts = (): { key: SortKey; label: string }[] => SORT_KEYS.map((key) => ({ key, label: t.memories.sorts[key] }));

interface ViewState {
  query: string;
  from: string;
  to: string;
  sort: SortKey;
}

const DEFAULT_VIEW: ViewState = { query: "", from: "", to: "", sort: "newest" };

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
  initialDate?: string;
  onOpenAccount: () => void;
  memories: MemoryDto[];
  onMemoryChange: (date: string, dto: MemoryDto | null) => void;
  photos: Photo[];
  onBusyChange: (busy: boolean) => void;
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
}

export function MemoriesPage({
  profile,
  modelReady,
  initialDate,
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
  const [selectedDate, setSelectedDate] = usePersistentState<string>(
    `blackshard.memories.selected.${profileId}`,
    today,
    isIsoDate,
  );
  const birthDate = profile.birthDate;
  const [busy, setBusy] = useState(false);
  const draftPrefix = entryDraftPrefix(profileId, "memory");
  const drafts = useEntryDrafts(draftPrefix);
  const weekday = useMemo(() => new Intl.DateTimeFormat(locale(), { weekday: "long" }), []);
  const selectDate = useCallback((date: string) => setSelectedDate(date), [setSelectedDate]);

  useEffect(() => {
    prefs.set(viewKey, JSON.stringify(view));
  }, [view, viewKey]);

  useEffect(() => {
    if (initialDate && isIsoDate(initialDate)) setSelectedDate(initialDate);
  }, [initialDate, setSelectedDate]);

  const byDate = useMemo(() => new Map(memories.map((m) => [m.memoryDate, m])), [memories]);

  useEffect(() => {
    if (byDate.has(selectedDate)) return;
    if (selectedDate > today) setSelectedDate(today);
    else if (birthDate && selectedDate < birthDate) setSelectedDate(birthDate);
  }, [selectedDate, birthDate, today, byDate, setSelectedDate]);

  const handleBusy = useCallback(
    (next: boolean) => {
      setBusy(next);
      onBusyChange(next);
    },
    [onBusyChange],
  );

  const current = byDate.get(selectedDate);
  const handleChange = useCallback((dto: MemoryDto | null) => onMemoryChange(selectedDate, dto), [onMemoryChange, selectedDate]);
  const adapter = useMemo(() => memoryAdapter(selectedDate), [selectedDate]);
  const dayPhotos = useMemo(
    () => photos.filter((p) => p.ownerKind === "memory" && p.ownerKey === selectedDate),
    [photos, selectedDate],
  );
  const dayPhotoMemories = useMemo(
    () => photos.filter((p) => p.ownerKind === "standalone" && p.takenOn === selectedDate).sort((a, b) => a.createdAt - b.createdAt),
    [photos, selectedDate],
  );
  const [addingPhotos, setAddingPhotos] = useState(false);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = view.query.trim().toLocaleLowerCase(locale());
    const result = memories.filter((m) => {
      if (view.from && m.memoryDate < view.from) return false;
      if (view.to && m.memoryDate > view.to) return false;
      if (q) {
        const text = (m.editedText ?? m.rawText ?? "").toLocaleLowerCase(locale());
        const label = formatMemoryDate(m.memoryDate).toLocaleLowerCase(locale());
        return text.includes(q) || label.includes(q) || m.memoryDate.includes(q);
      }
      return true;
    });
    return [...result].sort((a, b) =>
      view.sort === "newest" ? b.memoryDate.localeCompare(a.memoryDate) : a.memoryDate.localeCompare(b.memoryDate),
    );
  }, [memories, view]);

  const paged = usePaged(filtered, 40, filtered.findIndex((m) => m.memoryDate === selectedDate), JSON.stringify(view));
  const filtersActive = view.query.trim() !== "" || view.from !== "" || view.to !== "";

  function patchView(patch: Partial<ViewState>) {
    setView((prev) => ({ ...prev, ...patch }));
  }

  const needsBirth = birthDate === null;
  const age = birthDate ? lifeYear(birthDate, selectedDate) : 0;

  return (
    <SplitPage
      title={t.memories.page.title}
      description={t.memories.page.description}
      mainKey={selectedDate}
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
              <MemoryList memories={paged.visible} selectedDate={selectedDate} busy={busy} drafts={drafts} onSelect={selectDate} />
            )}
          </div>
          {paged.pageCount > 1 && (
            <Pagination page={paged.page} pageCount={paged.pageCount} onPageChange={(next) => {
              paged.setPage(next);
              listScrollRef.current?.scrollTo({ top: 0 });
            }} className="shrink-0 border-t border-border/60 pt-2" />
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
                <div className="space-y-2">
                  <Text variant="caption" className="tabular-nums">
                    {[
                      selectedDate === today ? t.memories.page.today : null,
                      weekday.format(parseDay(selectedDate)),
                      age > 0 ? t.memories.page.lifeYear(age) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  <Text as="h2" variant="question">
                    {formatMemoryDate(selectedDate)}
                  </Text>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedDate !== today && (
                    <Button variant="ghost" size="sm" onClick={() => setSelectedDate(today)} disabled={busy} className="mr-1">
                      {t.memories.page.today}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={t.memories.page.previousDay}
                    onClick={() => setSelectedDate(shiftDay(selectedDate, -1))}
                    disabled={busy || (birthDate !== null && selectedDate <= birthDate)}
                  >
                    <ChevronLeft />
                  </Button>
                  <DateField
                    label={t.memories.page.memoryDate}
                    value={selectedDate}
                    onChange={(v) => {
                      if (isIsoDate(v)) setSelectedDate(v);
                    }}
                    min={birthDate ?? undefined}
                    max={today}
                    align="right"
                    disabled={busy}
                    size="sm"
                    className="w-44"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={t.memories.page.nextDay}
                    onClick={() => setSelectedDate(shiftDay(selectedDate, 1))}
                    disabled={busy || selectedDate >= today}
                  >
                    <ChevronRight />
                  </Button>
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
                  key={selectedDate}
                  entry={current}
                  adapter={adapter}
                  draftKey={`${draftPrefix}${selectedDate}`}
                  modelReady={modelReady}
                  onChange={handleChange}
                  onBusyChange={handleBusy}
                  owner={{ kind: "memory", key: selectedDate }}
                  photos={dayPhotos}
                  onPhotoAdded={onPhotoAdded}
                  onPhotoUpdated={onPhotoUpdated}
                  onPhotoRemoved={onPhotoRemoved}
                  labels={t.memories.entry}
                />
              )}
              <Section
                title={t.memories.page.photoMemoriesTitle}
                description={t.memories.page.photoMemoriesDescription}
                actions={
                  <Button variant="outline" size="sm" onClick={() => setAddingPhotos(true)} disabled={busy}>
                    <ImagePlus /> {t.memories.page.addPhotoMemory}
                  </Button>
                }
              >
                {dayPhotoMemories.length === 0 ? (
                  <Text variant="small">{t.memories.page.noPhotoMemories}</Text>
                ) : (
                  <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                    {dayPhotoMemories.map((p, i) => (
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
                )}
              </Section>
            </div>
      <PhotoLightbox
        photos={dayPhotoMemories}
        index={photoIndex}
        onIndexChange={setPhotoIndex}
        onClose={() => setPhotoIndex(null)}
        birthDate={birthDate}
        onPhotoUpdated={onPhotoUpdated}
        onPhotoRemoved={(id: string) => {
          onPhotoRemoved(id);
          setPhotoIndex((i) => (i === null || dayPhotoMemories.length <= 1 ? null : Math.min(i, dayPhotoMemories.length - 2)));
        }}
      />
      <AddPhotoMemoriesDialog
        open={addingPhotos}
        onOpenChange={setAddingPhotos}
        birthDate={birthDate}
        defaultDate={selectedDate}
        onAdded={onPhotoAdded}
      />
    </SplitPage>
  );
}
