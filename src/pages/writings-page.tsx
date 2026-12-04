import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { PenLine, Plus, RotateCcw } from "lucide-react";

import type { Photo, Profile, WritingCategory, WritingDto } from "@/lib/api";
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
import { DraftBadge } from "@/components/draft-badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { SplitPage } from "@/components/layout/page";
import { SearchField } from "@/components/ui/search-field";
import { usePaged } from "@/lib/use-paged";
import { Pagination } from "@/components/ui/pagination";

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

interface ViewState {
  query: string;
  category: WritingCategory | "";
  sort: SortKey;
}

const DEFAULT_VIEW: ViewState = { query: "", category: "", sort: "added-desc" };

function loadView(key: string): ViewState {
  try {
    const raw = prefs.get(key);
    if (!raw) return DEFAULT_VIEW;
    const v = JSON.parse(raw) as Partial<ViewState>;
    return {
      query: typeof v.query === "string" ? v.query : "",
      category: isWritingCategory(v.category) ? v.category : "",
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

  const deferredQuery = useDeferredValue(view.query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLocaleLowerCase(locale());
    const result = writings.filter((w) => {
      if (view.category && w.category !== view.category) return false;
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
  }, [writings, view.category, view.sort, deferredQuery]);

  const paged = usePaged(filtered, 40, filtered.findIndex((w) => w.id === editorId), JSON.stringify(view));
  const filtersActive = view.query.trim() !== "" || view.category !== "";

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

  return (
    <SplitPage
      title={t.writings.page.title}
      description={t.writings.page.description}
      mainKey={editorId}
      aside={
        <>
          <Button
            onClick={() => setSelectedId(NEW_ID)}
            variant={editorId === NEW_ID ? "secondary" : "default"}
            className="w-full justify-start"
          >
            <Plus /> {t.writings.page.newWriting}
            {newHasDraft && <DraftBadge label={t.writings.page.hasDraft} className="ml-auto" />}
          </Button>

          <div className="space-y-2.5">
            <SearchField value={view.query} onChange={(v) => patchView({ query: v })} placeholder={t.writings.page.searchPlaceholder} label={t.writings.page.searchLabel} />
            <div className="grid grid-cols-2 gap-2">
              <Select
                aria-label={t.writings.page.filterByCategory}
                value={view.category}
                onChange={(e) => patchView({ category: e.target.value as WritingCategory | "" })}
                className="h-9 text-[13px]"
              >
                <option value="">{t.writings.page.all(formatInteger(writings.length))}</option>
                {WRITING_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} ({formatInteger(counts.get(c.key) ?? 0)})
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t.writings.page.sort}
                value={view.sort}
                onChange={(e) => patchView({ sort: e.target.value as SortKey })}
                className="h-9 text-[13px]"
              >
                {sorts().map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex h-5 items-center justify-between">
              <Text variant="caption" className="tabular-nums" aria-live="polite">
                {t.writings.page.count(filtered.length)}
              </Text>
              {filtersActive && (
                <button
                  type="button"
                  onClick={() => patchView({ query: "", category: "" })}
                  className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw className="size-3.5" /> {t.common.clear}
                </button>
              )}
            </div>
          </div>

          <div ref={listScrollRef} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <PenLine className="size-6 text-muted-foreground" aria-hidden="true" />
                <Text variant="small">
                  {filtersActive ? t.writings.page.noMatches : t.writings.page.empty}
                </Text>
              </div>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {paged.visible.map((w) => {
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
