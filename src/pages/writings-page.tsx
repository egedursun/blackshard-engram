import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { PenLine, Plus } from "lucide-react";

import type { Photo, Profile, SourceKind, WritingCategory, WritingDto } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { locale, t } from "@/i18n";
import { cn, prefs } from "@/lib/utils";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import {
  CATEGORY_BY_KEY,
  WRITING_CATEGORIES,
  formatWrittenOn,
  isWritingCategory,
  writingHeadline,
  writtenSortKey,
} from "@/lib/writings";
import { WritingEditor } from "@/components/writing-editor/writing-editor";
import { draftPrefix } from "@/components/writing-editor/form";
import { DraftBadge, DraftDot } from "@/components/draft-badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { OpensDetail, SplitPage, FadeScroll } from "@/components/layout/page";
import { ListToolbar } from "@/components/list-toolbar";
import { DateField } from "@/components/ui/date-field";
import { experienceMonth, todayIso } from "@/lib/experiences";
import { usePaged } from "@/lib/use-paged";
import { Pagination } from "@/components/ui/pagination";
import { NoResults } from "@/components/ui/no-results";

const NEW_ID = "new";

type SortKey = "added-desc" | "added-asc" | "written-desc" | "written-asc" | "title";
const SORT_KEYS: SortKey[] = ["added-desc", "added-asc", "written-desc", "written-asc", "title"];
const sorts = (): { key: SortKey; label: string }[] => [
  { key: "added-desc", label: t.writings.sorts.addedDesc },
  { key: "added-asc", label: t.writings.sorts.addedAsc },
  { key: "written-desc", label: t.writings.sorts.writtenDesc },
  { key: "written-asc", label: t.writings.sorts.writtenAsc },
  { key: "title", label: t.writings.sorts.title },
];

type OriginKey = "" | "typed" | SourceKind;
const ORIGINS: OriginKey[] = ["", "typed", "document", "text", "code"];

interface ViewState {
  query: string;
  category: WritingCategory | "";
  platform: string;
  origin: OriginKey;
  from: string;
  to: string;
  sort: SortKey;
}

const DEFAULT_VIEW: ViewState = { query: "", category: "", platform: "", origin: "", from: "", to: "", sort: "added-desc" };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: unknown) => (typeof v === "string" && ISO_DATE.test(v) ? v : "");

function writtenRange(value: string | null): [string, string] | null {
  if (!value) return null;
  return value.length === 4 ? [`${value}-01-01`, `${value}-12-31`] : [value, value];
}

function addedDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function loadView(key: string): ViewState {
  try {
    const raw = prefs.get(key);
    if (!raw) return DEFAULT_VIEW;
    const v = JSON.parse(raw) as Partial<ViewState>;
    return {
      query: typeof v.query === "string" ? v.query : "",
      category: isWritingCategory(v.category) ? v.category : "",
      platform: typeof v.platform === "string" ? v.platform : "",
      origin: ORIGINS.some((o) => o === v.origin) ? (v.origin as OriginKey) : "",
      from: date(v.from),
      to: date(v.to),
      sort: SORT_KEYS.some((k) => k === v.sort) ? (v.sort as SortKey) : "added-desc",
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

interface Props {
  profile: Profile;
  writings: WritingDto[];
  initialWritingId?: string;
  photos: Photo[];
  onWritingSaved: (writing: WritingDto) => void;
  onWritingRemoved: (id: string) => void;
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
}

export function WritingsPage({
  profile,
  writings,
  initialWritingId,
  photos,
  onWritingSaved,
  onWritingRemoved,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
}: Props) {
  const profileId = profile.id;
  const viewKey = `blackshard.writings.view.${profileId}`;
  const listScrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.writings`);
  const [view, setView] = useState<ViewState>(() => loadView(viewKey));
  const [selectedId, setSelectedId] = usePersistentState<string>(
    `blackshard.writings.selected.${profileId}`,
    NEW_ID,
    (v): v is string => typeof v === "string",
  );
  const [draftIds, setDraftIds] = useState<Set<string>>(() => {
    const prefix = draftPrefix(profileId);
    return new Set(prefs.keys(prefix).map((k) => k.slice(prefix.length)));
  });

  useEffect(() => {
    prefs.set(viewKey, JSON.stringify(view));
  }, [view, viewKey]);

  const byId = useMemo(() => new Map(writings.map((w) => [w.id, w])), [writings]);
  const selected = byId.get(selectedId);
  const editorId = selected ? selected.id : NEW_ID;

  useEffect(() => {
    if (initialWritingId) setSelectedId(initialWritingId);
  }, [initialWritingId, setSelectedId]);

  useEffect(() => {
    if (selectedId !== NEW_ID && !byId.has(selectedId)) setSelectedId(NEW_ID);
  }, [selectedId, byId, setSelectedId]);

  const writingPhotos = useMemo(
    () => (selected ? photos.filter((p) => p.ownerKind === "writing" && p.ownerKey === selected.id) : []),
    [photos, selected],
  );

  const counts = useMemo(() => {
    const out = new Map<WritingCategory, number>();
    for (const w of writings) out.set(w.category, (out.get(w.category) ?? 0) + 1);
    return out;
  }, [writings]);

  const platforms = useMemo(() => {
    const out = new Map<string, number>();
    for (const w of writings) if (w.platform?.trim()) out.set(w.platform.trim(), (out.get(w.platform.trim()) ?? 0) + 1);
    return [...out.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale()));
  }, [writings]);

  const deferredQuery = useDeferredValue(view.query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLocaleLowerCase(locale());
    const result = writings.filter((w) => {
      if (view.category && w.category !== view.category) return false;
      if (view.platform && w.platform?.trim() !== view.platform) return false;
      if (view.origin && (view.origin === "typed" ? w.sourceKind !== null : w.sourceKind !== view.origin)) return false;
      if (view.from || view.to) {
        const range = writtenRange(w.writtenOn);
        if (!range) return false;
        if (view.from && range[1] < view.from) return false;
        if (view.to && range[0] > view.to) return false;
      }
      if (!q) return true;
      return [w.title ?? "", w.platform ?? "", w.body, w.sourceName ?? "", w.sourceFormat ?? "", ...w.links, CATEGORY_BY_KEY.get(w.category)?.label ?? ""]
        .join(" ")
        .toLocaleLowerCase(locale())
        .includes(q);
    });
    const sorted = [...result];
    switch (view.sort) {
      case "added-desc":
        sorted.sort((a, b) => b.createdAt - a.createdAt);
        break;
      case "added-asc":
        sorted.sort((a, b) => a.createdAt - b.createdAt);
        break;
      case "written-desc":
      case "written-asc": {
        const dir = view.sort === "written-desc" ? -1 : 1;
        sorted.sort((a, b) => {
          const ka = writtenSortKey(a.writtenOn);
          const kb = writtenSortKey(b.writtenOn);
          if (!ka && !kb) return b.createdAt - a.createdAt;
          if (!ka) return 1;
          if (!kb) return -1;
          return ka.localeCompare(kb) * dir;
        });
        break;
      }
      case "title":
        sorted.sort((a, b) => writingHeadline(a).localeCompare(writingHeadline(b), locale()));
        break;
    }
    return sorted;
  }, [writings, view.category, view.platform, view.origin, view.from, view.to, view.sort, deferredQuery]);

  const paged = usePaged(filtered, 40, filtered.findIndex((w) => w.id === editorId), JSON.stringify(view));
  const filterCount = (view.category ? 1 : 0) + (view.platform ? 1 : 0) + (view.origin ? 1 : 0) + (view.from || view.to ? 1 : 0);
  const filtersActive = view.query.trim() !== "" || filterCount > 0;
  const today = todayIso();

  const groups = useMemo(() => {
    const out: { label: string; items: WritingDto[] }[] = [];
    for (const w of paged.visible) {
      let label = "";
      if (view.sort === "added-desc" || view.sort === "added-asc") label = experienceMonth(addedDay(w.createdAt));
      else if (view.sort === "written-desc" || view.sort === "written-asc") label = !w.writtenOn ? t.writings.page.undated : w.writtenOn.length === 4 ? w.writtenOn : experienceMonth(w.writtenOn);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(w);
      else out.push({ label, items: [w] });
    }
    return out;
  }, [paged.visible, view.sort]);

  const handleDraftChange = useCallback((id: string, hasDraft: boolean) => {
    setDraftIds((prev) => {
      if (prev.has(id) === hasDraft) return prev;
      const next = new Set(prev);
      if (hasDraft) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const handleSaved = useCallback(
    (writing: WritingDto) => {
      onWritingSaved(writing);
      setSelectedId(writing.id);
    },
    [onWritingSaved, setSelectedId],
  );

  const handleRemoved = useCallback(
    (id: string) => {
      onWritingRemoved(id);
      setSelectedId(NEW_ID);
    },
    [onWritingRemoved, setSelectedId],
  );

  function patchView(patch: Partial<ViewState>) {
    setView((prev) => ({ ...prev, ...patch }));
  }

  const newHasDraft = draftIds.has(NEW_ID);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || writings.length === 0) return;
    opened.current = true;
    if (selectedId === NEW_ID && !initialWritingId && !newHasDraft && filtered.length > 0) setSelectedId(filtered[0].id);
  }, [selectedId, initialWritingId, newHasDraft, filtered, writings.length, setSelectedId]);

  return (
    <SplitPage
      title={t.writings.page.title}
      description={t.writings.page.description}
      mainKey={editorId}
      aside={
        <>
          <ListToolbar
            action={
              <OpensDetail><Button onClick={() => setSelectedId(NEW_ID)} variant="outline" aria-pressed={editorId === NEW_ID} aria-label={`${t.common.add} · ${t.writings.page.newWriting}`} title={t.writings.page.newWriting} className={cn("relative shrink-0", editorId === NEW_ID && "bg-accent ring-brand-violet/40")}>
                <Plus /> {t.common.add}
                {newHasDraft && <DraftDot label={t.writings.page.hasDraft} />}
              </Button></OpensDetail>
            }
            query={view.query}
            onQueryChange={(v) => patchView({ query: v })}
            placeholder={t.writings.page.searchPlaceholder}
            searchLabel={t.writings.page.searchLabel}
            sort={{ value: view.sort, options: sorts(), onChange: (sort) => patchView({ sort }), label: t.writings.page.sort }}
            filters={{
              active: filterCount,
              children: (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <DateField label={t.writings.page.fromLabel} placeholder={t.writings.page.fromPlaceholder} value={view.from} onChange={(v) => patchView({ from: v })} min={profile.birthDate ?? undefined} max={view.to || today} clearable />
                    <DateField label={t.writings.page.toLabel} placeholder={t.writings.page.toPlaceholder} value={view.to} onChange={(v) => patchView({ to: v })} min={view.from || profile.birthDate || undefined} max={today} clearable align="right" />
                  </div>
                  <Select aria-label={t.writings.page.filterByCategory} value={view.category} onChange={(e) => patchView({ category: e.target.value as WritingCategory | "" })} className="h-9 text-[13px]">
                    <option value="">{t.writings.page.all(formatInteger(writings.length))}</option>
                    {WRITING_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label} ({formatInteger(counts.get(c.key) ?? 0)})
                      </option>
                    ))}
                  </Select>
                  <div className="grid grid-cols-2 gap-2">
                    <Select aria-label={t.writings.page.filterByPlatform} value={view.platform} onChange={(e) => patchView({ platform: e.target.value })} className="h-9 text-[13px]" disabled={platforms.length === 0 && view.platform === ""}>
                      <option value="">{t.writings.page.allPlatforms}</option>
                      {view.platform && !platforms.some(([name]) => name === view.platform) && <option value={view.platform}>{view.platform}</option>}
                      {platforms.map(([name, count]) => (
                        <option key={name} value={name}>
                          {name} ({formatInteger(count)})
                        </option>
                      ))}
                    </Select>
                    <Select aria-label={t.writings.page.filterByOrigin} value={view.origin} onChange={(e) => patchView({ origin: e.target.value as OriginKey })} className="h-9 text-[13px]">
                      {ORIGINS.map((o) => (
                        <option key={o || "all"} value={o}>
                          {t.writings.page.origins[o || "all"]}
                        </option>
                      ))}
                    </Select>
                  </div>
                </>
              ),
            }}
            status={filtersActive ? t.writings.page.countFiltered(filtered.length, writings.length) : t.writings.page.count(writings.length)}
            onClear={filterCount > 0 ? () => setView({ ...DEFAULT_VIEW, sort: view.sort, query: view.query }) : null}
          />

          <FadeScroll ref={listScrollRef} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
            {filtered.length === 0 && filtersActive ? (
              <NoResults compact noun={t.common.nouns.writing} total={writings.length} filtered={filterCount > 0} onClear={() => setView({ ...DEFAULT_VIEW, sort: view.sort })} />
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <PenLine className="size-6 text-muted-foreground" aria-hidden="true" />
                <Text variant="small">{t.writings.page.empty}</Text>
              </div>
            ) : (
              <div className="space-y-4">
                {groups.map((g, gi) => (
                  <section key={`${g.label}-${gi}`} className="space-y-0.5">
                    {g.label && <h3 className="px-3.5 pt-1 pb-1.5 text-[12px] font-medium text-muted-foreground">{g.label}</h3>}
                    <ul className="flex flex-col gap-0.5">
                      {g.items.map((w) => {
                        const active = w.id === editorId;
                        const meta = [
                          CATEGORY_BY_KEY.get(w.category)?.label,
                          w.sourceKind === "code" && w.sourceFormat ? t.writings.codeOf(w.sourceFormat) : null,
                          formatWrittenOn(w.writtenOn),
                          w.platform,
                        ].filter(Boolean);
                        return (
                          <li key={w.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedId(w.id)}
                              aria-current={active ? "true" : undefined}
                              className={cn(
                                "relative flex w-full cursor-pointer flex-col gap-1 rounded-xl px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                                active ? "bg-accent" : "hover:bg-accent/50",
                              )}
                            >
                              {active && (
                                <span className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />
                              )}
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-[11.5px] text-muted-foreground">{meta.join(" · ")}</span>
                                {draftIds.has(w.id) && <DraftBadge />}
                              </span>
                              <span className="line-clamp-1 text-[14px] font-medium break-words text-foreground">{writingHeadline(w)}</span>
                              {w.title && (
                                <span
                                  className={cn(
                                    "line-clamp-2 leading-5 break-words",
                                    w.sourceKind === "code" ? "font-mono text-[11.5px]" : "text-[12.5px]",
                                    active ? "text-foreground/80" : "text-muted-foreground",
                                  )}
                                >
                                  {w.body}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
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
        </>
      }
    >
      <WritingEditor
        key={editorId}
        profileId={profileId}
        writingId={editorId}
        writing={selected}
        birthDate={profile.birthDate}
        photos={writingPhotos}
        onPhotoAdded={onPhotoAdded}
        onPhotoUpdated={onPhotoUpdated}
        onPhotoRemoved={onPhotoRemoved}
        onSaved={handleSaved}
        onRemoved={handleRemoved}
        onDraftChange={handleDraftChange}
      />
    </SplitPage>
  );
}
