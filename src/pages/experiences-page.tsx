import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Captions, ChevronDown, ClipboardPaste, FolderOpen, Loader2, RotateCcw, SlidersHorizontal, Waves } from "lucide-react";

import { api, toBackendError, type Experience, type ModelStatus, type Photo, type Profile } from "@/lib/api";
import type { ModelDownload } from "@/lib/use-model-download";
import { DownloadBanner } from "@/components/download-banner";
import { closeImport, leaveImport, openFiles, openPaste, showImport, takeImported, useExperienceImport, type ImportSession } from "@/lib/experience-import";
import { durationLabel, experienceMonth, experienceShortDate, experienceWeekday, speakerName, todayIso, useExperiences } from "@/lib/experiences";
import { formatInteger } from "@/lib/format";
import { locale, t } from "@/i18n";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { usePaged } from "@/lib/use-paged";
import { ExperienceEmptyState } from "@/components/experience/experience-empty-state";
import { ExperienceListItem } from "@/components/experience/experience-list-item";
import { ExperienceView } from "@/components/experience/experience-view";
import { FileImport, PasteImport } from "@/components/experience/import-panel";
import { SplitPage } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { useMedia } from "@/lib/media-context";


type SortKey = "newest" | "oldest" | "added" | "longest";
type KindKey = "" | "audio" | "text";

const SORT_KEYS: SortKey[] = ["newest", "oldest", "added", "longest"];
const sorts = (): { key: SortKey; label: string }[] => SORT_KEYS.map((key) => ({ key, label: t.experiences.sorts[key] }));

interface ViewState {
  query: string;
  from: string;
  to: string;
  sort: SortKey;
  person: string;
  kind: KindKey;
}

const DEFAULT_VIEW: ViewState = { query: "", from: "", to: "", sort: "newest", person: "", kind: "" };
const PAGE_SIZE = 40;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isView(v: unknown): v is ViewState {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.query === "string" &&
    (o.from === "" || (typeof o.from === "string" && ISO_DATE.test(o.from))) &&
    (o.to === "" || (typeof o.to === "string" && ISO_DATE.test(o.to))) &&
    SORT_KEYS.some((k) => k === o.sort) &&
    typeof o.person === "string" &&
    (o.kind === "" || o.kind === "audio" || o.kind === "text")
  );
}

function size(e: Experience): number {
  return e.source === "audio" ? e.durationMs : e.wordCount * 400;
}

function ImportStatus({ session }: { session: ImportSession }) {
  const copy = t.experiences.page;
  const running = session.kind === "files" ? session.running : session.saving;
  const label =
    session.kind === "paste"
      ? copy.pasteDraft
      : session.running
        ? copy.importRunning(session.rows.filter((r) => r.state === "done" || r.state === "error").length, session.rows.filter((r) => !r.error).length)
        : session.failed > 0
          ? copy.importFailed(session.failed)
          : copy.importWaiting;
  const Icon = running ? Loader2 : session.kind === "paste" ? ClipboardPaste : AlertTriangle;
  return (
    <button
      type="button"
      onClick={showImport}
      className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl bg-brand-violet/[0.06] px-3 py-2.5 text-left outline-none ring-1 ring-inset ring-brand-violet/25 transition-colors hover:bg-brand-violet/[0.1] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className={cn("size-4 shrink-0", running ? "animate-spin text-brand-cyan" : session.kind === "files" && session.failed > 0 ? "text-warning" : "text-brand-lavender")} />
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/90 tabular-nums">{label}</span>
      <span className="shrink-0 text-[12px] font-medium text-brand-lavender">{copy.importShow}</span>
    </button>
  );
}

interface Props {
  profile: Profile;
  model: ModelStatus | null;
  modelDownload: ModelDownload;
  photos: Photo[];
  initialId?: string;
  onPhotoAdded: (p: Photo) => void;
  onPhotoUpdated: (p: Photo) => void;
  onPhotoRemoved: (id: string) => void;
}

export function ExperiencesPage({ profile, model, modelDownload, photos, initialId, onPhotoAdded, onPhotoUpdated, onPhotoRemoved }: Props) {
  const state = useExperiences();
  const mediaStore = useMedia();
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const items = useMemo(() => (state.items ?? []).filter((e) => !removed.has(e.id)), [state.items, removed]);
  const listRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profile.id}.experiences`);
  const [selectedId, setSelectedId] = usePersistentState<string>(`blackshard.experiences.selected.${profile.id}`, "", (v): v is string => typeof v === "string");
  const importing = useExperienceImport();
  const session = importing.session?.shown ? importing.session : null;
  const background = importing.session && !importing.session.shown ? importing.session : null;
  const [view, setView] = usePersistentState<ViewState>(`blackshard.experiences.view.${profile.id}`, DEFAULT_VIEW, isView);
  const query = view.query;
  const patchView = (patch: Partial<ViewState>) => setView({ ...view, ...patch });
  const loaded = state.items !== null;
  const [picking, setPicking] = useState(false);
  const [textHits, setTextHits] = useState<{ query: string; ids: Set<string> } | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  useEffect(() => {
    if (initialId) {
      setSelectedId(initialId);
      leaveImport();
    }
  }, [initialId, setSelectedId]);

  useEffect(() => {
    if (!loaded) return;
    if (selectedId && !items.some((e) => e.id === selectedId)) setSelectedId(items[0]?.id ?? "");
    else if (!selectedId && items.length > 0) setSelectedId(items[0].id);
  }, [loaded, items, selectedId, setSelectedId]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setTextHits(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .experienceSearch(q)
        .then((ids) => alive && setTextHits({ query: q, ids: new Set(ids) }))
        .catch(() => alive && setTextHits(null));
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, state.revision]);

  const people = useMemo(() => {
    const names = new Map<string, number>();
    for (const e of items) for (const s of e.speakers) if (!s.isSelf && s.segments > 0 && (s.personId || s.label)) names.set(s.name, (names.get(s.name) ?? 0) + 1);
    return [...names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale()));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale());
    const when = (a: Experience, b: Experience) => a.occurredOn.localeCompare(b.occurredOn) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.createdAt - b.createdAt;
    const order: Record<SortKey, (a: Experience, b: Experience) => number> = {
      newest: (a, b) => when(b, a),
      oldest: when,
      added: (a, b) => b.createdAt - a.createdAt,
      longest: (a, b) => size(b) - size(a) || when(b, a),
    };
    return items
      .filter((e) => {
        if (view.from && e.occurredOn < view.from) return false;
        if (view.to && e.occurredOn > view.to) return false;
        if (view.kind && e.source !== view.kind) return false;
        if (view.person && !e.speakers.some((s) => s.name === view.person)) return false;
        if (!q) return true;
        if (textHits?.query === query.trim() && textHits.ids.has(e.id)) return true;
        return [e.preview ?? "", e.sourceName ?? "", ...e.speakers.flatMap((s) => [s.name, speakerName(s)]), experienceShortDate(e.occurredOn), experienceWeekday(e.occurredOn), e.occurredOn].join(" ").toLocaleLowerCase(locale()).includes(q);
      })
      .sort(order[view.sort]);
  }, [items, query, view, textHits]);

  const filterCount = (view.from || view.to ? 1 : 0) + (view.person ? 1 : 0) + (view.kind ? 1 : 0);
  const filtersActive = query.trim() !== "" || filterCount > 0;
  const [filtersOpen, setFiltersOpen] = useState(filterCount > 0);
  const paged = usePaged(filtered, PAGE_SIZE, !session ? filtered.findIndex((e) => e.id === selectedId) : -1, JSON.stringify(view));
  const grouped = view.sort === "newest" || view.sort === "oldest";

  const groups = useMemo(() => {
    const out: { month: string; items: Experience[] }[] = [];
    for (const e of paged.visible) {
      const month = grouped ? experienceMonth(e.occurredOn) : "";
      const last = out[out.length - 1];
      if (last && last.month === month) last.items.push(e);
      else out.push({ month, items: [e] });
    }
    return out;
  }, [paged.visible, grouped]);

  const totalAudio = useMemo(() => items.reduce((n, e) => n + (e.source === "audio" ? e.durationMs : 0), 0), [items]);
  const knownSources = useMemo(() => new Set(items.flatMap((e) => (e.sourceName ? [e.sourceName] : []))), [items]);
  const selected = items.find((e) => e.id === selectedId) ?? null;

  const select = useCallback(
    (id: string) => {
      setSelectedId(id);
      leaveImport();
    },
    [setSelectedId],
  );

  const { refresh } = state;
  const refreshList = useCallback(() => void refresh(), [refresh]);

  function handleDeleted(id: string) {
    const index = filtered.findIndex((e) => e.id === id);
    const next = filtered[index + 1] ?? filtered[index - 1];
    setRemoved((prev) => new Set(prev).add(id));
    mediaStore.removeOwner("experience", id);
    setSelectedId(next?.id ?? "");
    void refresh();
  }

  async function pick() {
    setPicking(true);
    setPickError(null);
    try {
      const files = await api.experiencePickFiles();
      if (files.length > 0) openFiles(files, knownSources);
    } catch (err) {
      setPickError(toBackendError(err).message);
    } finally {
      setPicking(false);
    }
  }

  const finishImport = useCallback(
    async (ids: string[]) => {
      closeImport();
      await refresh();
      if (ids[0]) setSelectedId(ids[0]);
    },
    [refresh, setSelectedId],
  );

  useEffect(() => {
    const ids = importing.imported ? takeImported() : null;
    if (ids) void finishImport(ids);
  }, [importing.imported, finishImport]);

  const today = todayIso();

  const summary = [totalAudio > 0 ? t.experiences.page.summaryAudio(durationLabel(totalAudio) ?? "") : null, people.length > 0 ? t.experiences.page.summaryPeople(people.length) : null].filter(Boolean).join(" · ");

  return (
    <SplitPage
      title={t.experiences.page.title}
      description={t.experiences.page.description}
      banner={model && !model.complete ? <DownloadBanner icon={<Captions className="size-5" />} copy={t.experiences.models} status={model} task={modelDownload} /> : undefined}
      mainKey={session ? session.kind : `view-${selectedId}`}
      aside={
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <Button onClick={() => void pick()} disabled={picking} variant={items.length === 0 ? "secondary" : "default"} className="justify-start">
              {picking ? <Loader2 className="animate-spin" /> : <FolderOpen />} {t.experiences.page.import}
            </Button>
            <Button variant="outline" size="icon" onClick={openPaste} aria-label={t.experiences.page.pasteAria} title={t.experiences.page.pasteTitle}>
              <ClipboardPaste />
            </Button>
          </div>
          {pickError && items.length > 0 && <p className="text-[12px] text-destructive">{pickError}</p>}
          {background && <ImportStatus session={background} />}

          <div className="space-y-2.5">
            <SearchField value={query} onChange={(v) => patchView({ query: v })} placeholder={t.experiences.page.searchPlaceholder} label={t.experiences.page.searchLabel} />
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Select aria-label={t.experiences.page.sort} value={view.sort} onChange={(e) => patchView({ sort: e.target.value as SortKey })} className="h-9 text-[13px]">
                  {sorts().map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                variant="outline"
                onClick={() => setFiltersOpen((open) => !open)}
                aria-expanded={filtersOpen}
                aria-controls="experience-filters"
                title={filtersOpen ? t.experiences.page.filtersHide : t.experiences.page.filtersShow}
                className={cn("h-9 shrink-0 gap-2 px-3 text-[13px]", filterCount > 0 && "text-foreground ring-brand-violet/45")}
              >
                <SlidersHorizontal className="size-4" />
                {t.experiences.page.filters}
                {filterCount > 0 && <span className="grid size-[18px] place-items-center rounded-full bg-brand-violet/25 font-mono text-[10.5px] tabular-nums text-brand-lavender">{filterCount}</span>}
                <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform duration-200", filtersOpen && "rotate-180")} />
              </Button>
            </div>
            {filtersOpen && (
              <div id="experience-filters" className="space-y-2 rounded-xl bg-card/40 p-2 ring-1 ring-inset ring-border/60">
                <div className="grid grid-cols-2 gap-2">
                  <DateField label={t.experiences.page.fromLabel} placeholder={t.experiences.page.fromPlaceholder} value={view.from} onChange={(v) => patchView({ from: v })} min={profile.birthDate ?? undefined} max={view.to || today} clearable />
                  <DateField label={t.experiences.page.toLabel} placeholder={t.experiences.page.toPlaceholder} value={view.to} onChange={(v) => patchView({ to: v })} min={view.from || profile.birthDate || undefined} max={today} clearable align="right" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Select aria-label={t.experiences.page.filterByPerson} value={view.person} onChange={(e) => patchView({ person: e.target.value })} className="h-9 text-[13px]" disabled={people.length === 0 && view.person === ""}>
                    <option value="">{t.experiences.page.everyone}</option>
                    {view.person && !people.some(([name]) => name === view.person) && <option value={view.person}>{view.person}</option>}
                    {people.map(([name, count]) => (
                      <option key={name} value={name}>
                        {name} ({formatInteger(count)})
                      </option>
                    ))}
                  </Select>
                  <Select aria-label={t.experiences.page.filterByKind} value={view.kind} onChange={(e) => patchView({ kind: e.target.value as KindKey })} className="h-9 text-[13px]">
                    <option value="">{t.experiences.page.allKinds}</option>
                    <option value="audio">{t.experiences.page.kindAudio}</option>
                    <option value="text">{t.experiences.page.kindText}</option>
                  </Select>
                </div>
              </div>
            )}
            <div className="flex min-h-5 items-center justify-between gap-2 px-0.5">
              <Text variant="caption" className="tabular-nums" aria-live="polite">
                {!loaded ? t.common.loading : filtersActive ? t.experiences.page.countFiltered(filtered.length, items.length) : t.experiences.page.count(items.length)}
              </Text>
              {filtersActive && (
                <button
                  type="button"
                  onClick={() => setView({ ...DEFAULT_VIEW, sort: view.sort })}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RotateCcw className="size-3.5" /> {t.experiences.page.clearFilters}
                </button>
              )}
            </div>
          </div>

          <div ref={listRef} className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
            {!loaded ? (
              state.error ? (
                <div className="flex flex-col items-start gap-2 py-6">
                  <p className="text-[12.5px] leading-5 text-destructive">{state.error}</p>
                  <Button variant="outline" size="sm" onClick={() => void state.refresh()}>
                    <RotateCcw /> {t.common.retry}
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2 py-8 text-[12.5px] text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> {t.common.loading}
                </div>
              )
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Waves className="size-6 text-muted-foreground" aria-hidden="true" />
                <Text variant="small">{items.length === 0 ? t.experiences.page.empty : t.experiences.page.noMatches}</Text>
              </div>
            ) : (
              <div className="space-y-4">
                {groups.map((g, gi) => (
                  <section key={`${g.month}-${gi}`} className="space-y-0.5">
                    {g.month && <h3 className="px-3.5 pt-1 pb-1.5 text-[12px] font-medium text-muted-foreground">{g.month}</h3>}
                    <ul className="flex flex-col gap-0.5">
                      {g.items.map((e) => (
                        <li key={e.id}>
                          <ExperienceListItem experience={e} progress={state.progress.get(e.id)} active={!session && e.id === selectedId} onSelect={select} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>
          {paged.pageCount > 1 && (
            <Pagination
              page={paged.page}
              pageCount={paged.pageCount}
              onPageChange={(next) => {
                paged.setPage(next);
                listRef.current?.scrollTo({ top: 0 });
              }}
              className="shrink-0 border-t border-border/60 pt-2"
            />
          )}
          {loaded && state.error && <p className="shrink-0 text-[12px] leading-4 text-destructive">{state.error}</p>}
          {loaded && summary && <p className="shrink-0 border-t border-border/60 pt-3 text-[11.5px] text-muted-foreground tabular-nums [@media(max-height:760px)]:hidden">{summary}</p>}
        </>
      }
    >
      {session?.kind === "files" ? (
        <FileImport session={session} birthDate={profile.birthDate} onBack={closeImport} onDone={(ids) => void finishImport(ids)} />
      ) : session?.kind === "paste" ? (
        <PasteImport session={session} birthDate={profile.birthDate} onBack={closeImport} />
      ) : selected ? (
        <ExperienceView
          key={selected.id}
          experience={selected}
          progress={state.progress.get(selected.id)}
          birthDate={profile.birthDate}
          photos={photos}
          onChanged={refreshList}
          onDeleted={handleDeleted}
          onPhotoAdded={onPhotoAdded}
          onPhotoUpdated={onPhotoUpdated}
          onPhotoRemoved={onPhotoRemoved}
        />
      ) : loaded ? (
        <ExperienceEmptyState onFiles={() => void pick()} onPaste={openPaste} busy={picking} error={pickError} />
      ) : null}
    </SplitPage>
  );
}
