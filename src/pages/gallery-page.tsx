import { useCallback, useEffect, useMemo, useState } from "react";
import { AudioLines, Film, ImageOff, ImagePlus, RotateCcw, ScanEye } from "lucide-react";

import type { MediaItem, Photo, VisionStatus } from "@/lib/api";
import { useMedia } from "@/lib/media-context";
import { AddMediaMemoriesDialog } from "@/components/add-media-memories-dialog";
import { MediaDetailDialog } from "@/components/media-detail-dialog";
import { AudioCard, VideoCard } from "@/pages/gallery/media-card";
import type { VisionDownload } from "@/lib/use-vision-download";
import { DownloadBanner } from "@/components/download-banner";
import type { MemoryOwners } from "@/lib/memory-when";
import { formatInteger } from "@/lib/format";
import { cn, prefs } from "@/lib/utils";
import { t } from "@/i18n";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { isPreview } from "@/lib/preview-flag";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { AddPhotoMemoriesDialog } from "@/components/add-photo-memories-dialog";
import { Text } from "@/components/ui/typography";
import { PAGE_CONTAINER, useEdgeFade } from "@/components/layout/page";
import { useIsPhone } from "@/lib/use-phone";
import { GalleryToolbar } from "@/pages/gallery/gallery-toolbar";
import { PhotoCard, photoDetail } from "@/pages/gallery/photo-card";
import { PAGE_SIZES, TABS, filterPhotos, filtersActive as hasActiveFilters, galleryViewKey, itemsFor, loadView, ownerLabel, yearsOf, type GalleryView, type MediaTab, type TabKey } from "@/pages/gallery/gallery-view";
import { NoResults } from "@/components/ui/no-results";

interface Props {
  photos: Photo[];
  vision: VisionStatus | null;
  visionDownload: VisionDownload;
  birthDate: string | null;
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
  onOpenQuestion: (id: string) => void;
  onOpenMemory: (id: string) => void;
  onOpenWriting: (id: string) => void;
  writingTitles: Record<string, string>;
  memoryOwners: MemoryOwners;
  onOpenExperience: (id: string) => void;
  onOpenPerson: (id: string) => void;
  onOpenAnecdote: (id: string) => void;
  peopleTitles: Record<string, string>;
  anecdoteTitles: Record<string, string>;
  experienceTitles: Record<string, string>;
  profileId: string;
}

interface LightboxState {
  ids: string[];
  index: number;
}

export function GalleryPage({
  photos,
  vision,
  visionDownload,
  birthDate,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
  onOpenQuestion,
  onOpenMemory,
  onOpenWriting,
  writingTitles,
  memoryOwners,
  onOpenExperience,
  onOpenPerson,
  onOpenAnecdote,
  peopleTitles,
  anecdoteTitles,
  experienceTitles,
  profileId,
}: Props) {
  const storageKey = galleryViewKey(profileId);
  const phone = useIsPhone();
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.gallery`);
  const [fadeRef, fadeStyle] = useEdgeFade(true, scrollRef);
  const [view, setView] = useState<GalleryView>(() => loadView(storageKey));
  const [adding, setAdding] = useState(false);
  const store = useMedia();
  const [detail, setDetail] = useState<string | null>(null);
  const titles = useMemo(
    () => ({ writings: writingTitles, experiences: experienceTitles, memories: memoryOwners, people: peopleTitles, anecdotes: anecdoteTitles }),
    [writingTitles, experienceTitles, memoryOwners, peopleTitles, anecdoteTitles],
  );
  const [lightbox, setLightbox] = useState<LightboxState | null>(() => {
    const param = isPreview ? new URLSearchParams(window.location.search).get("lightbox") : null;
    return param === null ? null : { ids: filterPhotos(photos, view, titles).map((p) => p.id), index: Number(param) };
  });

  useEffect(() => {
    prefs.set(storageKey, JSON.stringify(view));
  }, [view, storageKey]);

  const items = useMemo(() => itemsFor(view.media, photos, store.media), [view.media, photos, store.media]);
  const mediaCounts = useMemo<Record<MediaTab, number>>(
    () => ({ photos: photos.length, videos: store.media.filter((m) => m.kind === "video").length, audio: store.media.filter((m) => m.kind === "audio").length }),
    [photos, store.media],
  );
  const mediaById = useMemo(() => new Map(store.media.map((m) => [m.id, m])), [store.media]);
  const counts = useMemo(() => {
    const out = Object.fromEntries(TABS.map((x) => [x.key, 0])) as Record<TabKey, number>;
    for (const p of items) for (const x of TABS) if (x.matches(p)) out[x.key] += 1;
    return out;
  }, [items]);
  const years = useMemo(() => yearsOf(items, view.tab === "standalone" ? "standalone" : "memory", titles), [items, view.tab, titles]);
  const filtered = useMemo(() => filterPhotos(items, view, titles), [items, view, titles]);
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / view.pageSize));
  const current = Math.min(view.page, pageCount);
  const pageStart = (current - 1) * view.pageSize;
  const visible = filtered.slice(pageStart, pageStart + view.pageSize);
  const active = hasActiveFilters(view);
  const filtersNarrow = view.captionFilter !== "any" || view.partFilter !== "" || view.year !== "";

  const lightboxPhotos = useMemo(() => (lightbox ? lightbox.ids.flatMap((id) => byId.get(id) ?? []) : []), [lightbox, byId]);
  const lightboxIndex = lightbox && lightboxPhotos.length > 0 ? Math.min(lightbox.index, lightboxPhotos.length - 1) : null;

  const patch = useCallback(
    (next: Partial<GalleryView>) => {
      setView((prev) => ({ ...prev, ...next, page: next.page ?? 1 }));
      scrollRef.current?.scrollTo({ top: 0 });
    },
    [scrollRef],
  );

  const resetFilters = () => patch({ query: "", captionFilter: "any", partFilter: "", year: "" });

  const openPhoto = useCallback(
    (photoId: string) => {
      const ids = filtered.map((p) => p.id);
      setLightbox({ ids, index: Math.max(0, ids.indexOf(photoId)) });
    },
    [filtered],
  );

  function sourceOf(item: MediaItem): string {
    return ownerLabel(itemsFor(item.kind === "video" ? "videos" : "audio", [], [item])[0], titles);
  }

  function openSource(item: MediaItem) {
    if (item.ownerKind === "answer") onOpenQuestion(item.ownerKey);
    else if (item.ownerKind === "memory") onOpenMemory(item.ownerKey);
    else if (item.ownerKind === "writing") onOpenWriting(item.ownerKey);
    else if (item.ownerKind === "experience") onOpenExperience(item.ownerKey);
    else if (item.ownerKind === "anecdote") onOpenAnecdote(item.ownerKey);
  }

  const closeThen =
    <T,>(go: (value: T) => void) =>
    (value: T) => {
      setLightbox(null);
      go(value);
    };

  const toolbar = (
      <div className={cn(PAGE_CONTAINER, "flex shrink-0 flex-col pt-5 md:pt-12 short:pt-5")}>
        <PageHeader title={t.gallery.title} description={t.gallery.description} />
        {vision && vision.supported && !vision.ready && (
          <div className="pt-4 pb-2">
            <DownloadBanner icon={<ScanEye className="size-5" />} copy={t.gallery.vision} status={vision} task={visionDownload} />
          </div>
        )}
        <GalleryToolbar view={view} mediaCounts={mediaCounts} counts={counts} years={years} onChange={patch} onAdd={() => setAdding(true)} />
        <div className="flex h-6 items-center justify-between">
          <Text variant="caption" className="tabular-nums" aria-live="polite">
            {t.gallery.countOf[view.media](filtered.length)}
            {filtered.length > 0 && ` · ${t.gallery.showing(formatInteger(pageStart + 1), formatInteger(Math.min(pageStart + view.pageSize, filtered.length)))}`}
          </Text>
          {active && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3.5" /> {t.gallery.clearFilters}
            </button>
          )}
        </div>
      </div>
  );

  return (
    <div className="flex h-full flex-col">
      {!phone && toolbar}
      <div ref={fadeRef} style={fadeStyle} id="gallery-panel" role="tabpanel" aria-labelledby={`gallery-media-${view.media}`} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        {phone && toolbar}
        <div className={cn(PAGE_CONTAINER, "pt-4 pb-16 md:pt-6")}>
          {visible.length === 0 && active ? (
            <NoResults noun={t.common.nouns[view.media === "videos" ? "video" : view.media === "audio" ? "audio" : "photo"]} total={counts[view.tab]} filtered={filtersNarrow} onClear={resetFilters} />
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-20 text-center">
              {view.media === "videos" ? <Film className="size-8 text-muted-foreground" aria-hidden="true" /> : view.media === "audio" ? <AudioLines className="size-8 text-muted-foreground" aria-hidden="true" /> : <ImageOff className="size-8 text-muted-foreground" aria-hidden="true" />}
              <Text variant="h3">{view.tab === "standalone" ? t.gallery.emptyStandaloneTitle[view.media] : t.gallery.emptyTitle[view.media]}</Text>
              <Text variant="small" className="max-w-xl">{view.tab === "standalone" ? t.gallery.emptyStandaloneBody[view.media] : t.gallery.emptyBody[view.media]}</Text>
              <Button size="sm" onClick={() => setAdding(true)} className="mt-2">
                {view.media === "videos" ? <Film /> : view.media === "audio" ? <AudioLines /> : <ImagePlus />} {t.gallery.addMemory[view.media]}
              </Button>
            </div>
          ) : view.media === "photos" ? (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 lg:grid-cols-3">
              {visible.map((p) => (
                <li key={p.id}>
                  <PhotoCard photo={p} titles={titles} onOpen={openPhoto} />
                </li>
              ))}
            </ul>
          ) : view.media === "videos" ? (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 lg:grid-cols-3">
              {visible.flatMap((p) => {
                const item = mediaById.get(p.id);
                return item ? [<li key={p.id}><VideoCard item={item} label={photoDetail(p, titles)} category={p.ownerKind === "standalone" ? t.gallery.standaloneKind[view.media] : t.gallery.categories[p.ownerKind]} onOpen={setDetail} /></li>] : [];
              })}
            </ul>
          ) : (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 lg:grid-cols-3">
              {visible.flatMap((p) => {
                const item = mediaById.get(p.id);
                return item ? [<li key={p.id}><AudioCard item={item} label={photoDetail(p, titles)} category={p.ownerKind === "standalone" ? t.gallery.standaloneKind[view.media] : t.gallery.categories[p.ownerKind]} onOpen={setDetail} /></li>] : [];
              })}
            </ul>
          )}

          {filtered.length > PAGE_SIZES[0] && (
            <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
              <Select aria-label={t.gallery.perPage} value={view.pageSize} onChange={(e) => patch({ pageSize: Number(e.target.value) })} className="w-36">
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {t.gallery.perPageOption(n)}
                  </option>
                ))}
              </Select>
              <Pagination page={current} pageCount={pageCount} onPageChange={(page) => patch({ page })} />
              <span className="w-36 max-sm:hidden" aria-hidden="true" />
            </div>
          )}
        </div>
      </div>
      <PhotoLightbox
        photos={lightboxPhotos}
        index={lightboxIndex}
        onIndexChange={(index) => setLightbox((prev) => (prev ? { ...prev, index } : prev))}
        onClose={() => setLightbox(null)}
        onOpenQuestion={closeThen(onOpenQuestion)}
        onOpenMemory={closeThen(onOpenMemory)}
        onOpenWriting={closeThen(onOpenWriting)}
        writingTitles={writingTitles}
        memoryOwners={memoryOwners}
        onOpenExperience={closeThen(onOpenExperience)}
        experienceTitles={experienceTitles}
        onOpenPerson={closeThen(onOpenPerson)}
        onOpenAnecdote={closeThen(onOpenAnecdote)}
        peopleTitles={peopleTitles}
        anecdoteTitles={anecdoteTitles}
        birthDate={birthDate}
        onPhotoUpdated={onPhotoUpdated}
        onPhotoRemoved={onPhotoRemoved}
      />
      <MediaDetailDialog
        item={detail ? (mediaById.get(detail) ?? null) : null}
        sourceLabel={detail && mediaById.get(detail) ? sourceOf(mediaById.get(detail) as MediaItem) : null}
        birthDate={birthDate}
        onClose={() => setDetail(null)}
        onUpdated={store.update}
        onRemoved={store.remove}
        onOpenSource={(item) => {
          setDetail(null);
          openSource(item);
        }}
      />
      {view.media !== "photos" && (
        <AddMediaMemoriesDialog
          kind={view.media}
          open={adding}
          onOpenChange={setAdding}
          birthDate={birthDate}
          onAdded={(added) => {
            store.add(added);
            setView((prev) => ({ ...prev, tab: prev.tab === "all" || prev.tab === "standalone" ? prev.tab : "standalone", page: 1 }));
          }}
        />
      )}
      <AddPhotoMemoriesDialog
        open={adding && view.media === "photos"}
        onOpenChange={setAdding}
        birthDate={birthDate}
        onAdded={(photo) => {
          onPhotoAdded(photo);
          setView((prev) => ({ ...prev, tab: prev.tab === "all" || prev.tab === "standalone" ? prev.tab : "standalone", page: 1 }));
        }}
      />
    </div>
  );
}
