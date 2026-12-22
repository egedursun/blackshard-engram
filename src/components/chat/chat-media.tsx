import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioLines, Check, ChevronLeft, ChevronRight, Download, File, FileText, FileX, Film, FolderOpen, ImageOff, Info, Loader2, Package, TriangleAlert } from "lucide-react";

import { t } from "@/i18n";
import { api, fileUrl, type ChatAttachmentRef, type MediaItem } from "@/lib/api";
import { onPhone } from "@/lib/api/phone-files";
import { formatBytes, formatDateTime, formatInteger } from "@/lib/format";
import { isRemote } from "@/lib/preview-flag";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { LightboxShell } from "@/components/lightbox-shell";
import { AudioPlayer, VideoDialog, VideoThumb } from "@/components/media-player";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";

const LARGE_BYTES = 100 * 1024 * 1024;
const SWIPE_PX = 48;

export interface ChatMediaEntry {
  id: string;
  name: string;
  path: string;
  at: number;
  bytes?: number;
  missing?: boolean;
  details?: () => void;
}

interface Registry {
  register: (entry: ChatMediaEntry) => () => void;
  open: (id: string) => void;
}

const MediaContext = createContext<Registry | null>(null);

export function useSaveCopy(id: string) {
  const action = useAction();
  const [saved, setSaved] = useState<string | null>(null);
  const { clear } = action;
  useEffect(() => {
    setSaved(null);
    clear();
  }, [id, clear]);
  const run = useCallback(() => {
    setSaved(null);
    void action.run(async () => {
      const path = await api.archiveSaveCopy(id);
      if (path) setSaved(path);
    });
  }, [action, id]);
  return { run, busy: action.busy, error: action.error, saved };
}

type SaveState = ReturnType<typeof useSaveCopy>;

export function SaveNotice({ save, bytes, className }: { save: SaveState; bytes?: number; className?: string }) {
  const M = t.chat.media;
  if (save.busy && bytes !== undefined && bytes >= LARGE_BYTES) {
    return (
      <p role="status" className={cn("flex items-center gap-1.5 text-[12px] text-muted-foreground", className)}>
        <Loader2 className="size-3.5 shrink-0 animate-spin" /> {M.large(formatBytes(bytes))}
      </p>
    );
  }
  if (save.error) {
    return (
      <p role="alert" className={cn("flex items-start gap-1.5 text-[12px] text-destructive [overflow-wrap:anywhere]", className)}>
        <TriangleAlert className="mt-px size-3.5 shrink-0" /> {M.failed(save.error)}
      </p>
    );
  }
  if (save.saved) {
    return (
      <p role="status" className={cn("flex items-start gap-1.5 text-[12px] text-success [overflow-wrap:anywhere]", className)}>
        <Check className="mt-px size-3.5 shrink-0" /> {onPhone() ? M.savedPhone : M.savedTo(save.saved)}
      </p>
    );
  }
  return null;
}

function IconAction({ label, onClick, disabled, busy, children }: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean; children: ReactNode }) {
  return (
    <Tip content={label}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || busy}
        aria-label={label}
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 max-md:size-10 max-md:rounded-full"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : children}
      </button>
    </Tip>
  );
}

export function FileActions({ id, name, missing, save }: { id: string; name: string; missing?: boolean; save: SaveState }) {
  const M = t.chat.media;
  if (missing) return null;
  return (
    <>
      <IconAction label={M.downloadNamed(name)} onClick={save.run} busy={save.busy}>
        <Download className="size-4" />
      </IconAction>
      {!isRemote && (
        <IconAction label={M.reveal} onClick={() => void api.archiveReveal(id).catch(() => undefined)}>
          <FolderOpen className="size-4" />
        </IconAction>
      )}
    </>
  );
}

function iconOf(kind: ChatAttachmentRef["kind"]) {
  return kind === "package" ? Package : kind === "file" ? File : kind === "video" ? Film : kind === "audio" ? AudioLines : FileText;
}

export function AttachmentCard({ item, className }: { item: ChatAttachmentRef; className?: string }) {
  const L = t.chat.composer;
  const M = t.chat.media;
  const save = useSaveCopy(item.id);
  const Icon = iconOf(item.kind);
  const ext = item.name.includes(".") ? item.name.split(".").pop()?.toUpperCase() : null;
  const meta = item.missing ? M.missingShort : [ext, item.bytes ? formatBytes(item.bytes) : null, item.kind === "document" && item.chars ? L.chars(item.chars) : item.kind === "package" ? L.package : null].filter(Boolean).join(" · ");
  return (
    <div className={cn("w-full max-w-md space-y-1.5", className)}>
      <div className={cn("flex items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 ring-1 ring-inset", item.missing ? "ring-border/50" : "ring-border/70")}>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", item.missing ? "bg-muted/40 text-muted-foreground ring-border/60" : "bg-brand-violet/10 text-brand-lavender ring-brand-violet/25")}>
          {item.missing ? <FileX className="size-4" /> : <Icon className="size-4" />}
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className={cn("block truncate text-[13.5px] font-medium", item.missing ? "text-muted-foreground" : "text-foreground/90")} title={item.name}>
            {item.name}
          </span>
          {meta && <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">{meta}</span>}
        </span>
        <FileActions id={item.id} name={item.name} missing={item.missing} save={save} />
      </div>
      <SaveNotice save={save} bytes={item.bytes} className="px-1" />
    </div>
  );
}

function asVideo(a: ChatAttachmentRef): MediaItem {
  return { id: a.id, kind: "video", ownerKind: "standalone", ownerKey: "", path: a.path, originalName: a.name, mime: "video/mp4", byteSize: a.bytes ?? 0, caption: null, position: 0, takenOn: null, createdAt: 0, updatedAt: 0 };
}

export function MediaName({ item, save }: { item: ChatAttachmentRef; save: SaveState }) {
  const Icon = iconOf(item.kind);
  return (
    <span className="flex min-w-0 items-center gap-2 px-0.5 text-[11.5px] text-muted-foreground">
      <Icon className="size-3.5 shrink-0 text-brand-lavender" />
      <span className="min-w-0 truncate" title={item.name}>
        {item.name}
      </span>
      {item.bytes ? <span className="shrink-0 tabular-nums">· {formatBytes(item.bytes)}</span> : null}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        <FileActions id={item.id} name={item.name} missing={item.missing} save={save} />
      </span>
    </span>
  );
}

function MissingTile({ item, className }: { item: ChatAttachmentRef; className?: string }) {
  const M = t.chat.media;
  return (
    <div className={cn("flex w-full max-w-sm items-start gap-3 rounded-xl bg-muted/20 px-3.5 py-3 text-left ring-1 ring-inset ring-border/60", className)}>
      <ImageOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 space-y-0.5">
        <span className="block truncate text-[13px] font-medium text-foreground/85" title={item.name}>
          {item.name}
        </span>
        <span className="block text-[12px] leading-5 text-muted-foreground">{M.missingTitle}</span>
      </span>
    </div>
  );
}

export function ChatVideo({ item, className }: { item: ChatAttachmentRef; className?: string }) {
  const M = t.chat.media;
  const [open, setOpen] = useState(false);
  const save = useSaveCopy(item.id);
  if (item.missing) return <MissingTile item={item} className={className} />;
  const video = asVideo(item);
  return (
    <div className={cn("w-full max-w-sm space-y-1.5", className)}>
      <MediaName item={item} save={save} />
      <VideoThumb item={video} onOpen={() => setOpen(true)} label={M.play(item.name)} className="aspect-video w-full" />
      <SaveNotice save={save} bytes={item.bytes} className="px-1" />
      <VideoDialog
        item={open ? video : null}
        onClose={() => setOpen(false)}
        actions={<FileActions id={item.id} name={item.name} save={save} />}
        notice={<SaveNotice save={save} bytes={item.bytes} />}
      />
    </div>
  );
}

export function ChatAudio({ item, className, player }: { item: ChatAttachmentRef; className?: string; player?: ReactNode }) {
  const save = useSaveCopy(item.id);
  if (item.missing) return <MissingTile item={item} className={className} />;
  return (
    <div className={cn("w-full max-w-lg space-y-1.5", className)}>
      <MediaName item={item} save={save} />
      {player ?? <AudioPlayer item={item} />}
      <SaveNotice save={save} bytes={item.bytes} className="px-1" />
    </div>
  );
}

export function ChatMediaProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, ChatMediaEntry>());
  const root = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<ChatMediaEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const registry = useMemo<Registry>(
    () => ({
      register: (entry) => {
        entries.current.set(entry.id, entry);
        return () => {
          if (entries.current.get(entry.id) === entry) entries.current.delete(entry.id);
        };
      },
      open: (id) => {
        const order = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-chat-media]") ?? []).map((el) => el.dataset.chatMedia ?? "");
        const seen = new Set<string>();
        const ordered = order.filter((key) => !seen.has(key) && seen.add(key)).map((key) => entries.current.get(key)).filter((e): e is ChatMediaEntry => e !== undefined && !e.missing);
        const at = ordered.findIndex((e) => e.id === id);
        if (at < 0) return;
        setList(ordered);
        setIndex(at);
      },
    }),
    [],
  );
  return (
    <MediaContext.Provider value={registry}>
      <div ref={root} className="contents">
        {children}
      </div>
      {list && <ChatLightbox entries={list} index={index} onIndex={setIndex} onClose={() => setList(null)} />}
    </MediaContext.Provider>
  );
}

export function useChatImage(entry: ChatMediaEntry): { open: () => void; standalone: ReactNode } {
  const registry = useContext(MediaContext);
  const [alone, setAlone] = useState(false);
  const key = `${entry.id}|${entry.path}|${entry.name}|${entry.at}|${entry.missing}|${entry.bytes}`;
  const latest = useRef(entry);
  latest.current = entry;
  useEffect(() => {
    if (!registry) return;
    return registry.register(latest.current);
  }, [registry, key]);
  const open = useCallback(() => (registry ? registry.open(latest.current.id) : setAlone(true)), [registry]);
  return { open, standalone: alone ? <ChatLightbox entries={[entry]} index={0} onIndex={() => undefined} onClose={() => setAlone(false)} /> : null };
}

export function ChatImage({ item, at, className, imageClassName }: { item: ChatAttachmentRef; at: number; className?: string; imageClassName?: string }) {
  const M = t.chat.media;
  const [broken, setBroken] = useState(false);
  const missing = item.missing || broken;
  const entry = useMemo<ChatMediaEntry>(() => ({ id: item.id, name: item.name, path: item.path, at, bytes: item.bytes, missing }), [item.id, item.name, item.path, at, item.bytes, missing]);
  const { open, standalone } = useChatImage(entry);
  if (missing) return <MissingTile item={item} className={className} />;
  return (
    <>
    <button
      type="button"
      data-chat-media={item.id}
      onClick={open}
      aria-label={M.enlarge(item.name)}
      className={cn("group relative block w-fit cursor-zoom-in overflow-hidden rounded-xl bg-background/60 ring-1 ring-inset ring-border/70 outline-none transition-shadow hover:ring-border focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <img src={fileUrl(item.path)} alt={item.name} loading="lazy" draggable={false} onError={() => setBroken(true)} className={cn("block object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]", imageClassName)} />
    </button>
    {standalone}
    </>
  );
}

function ChatLightbox({ entries, index, onIndex, onClose }: { entries: ChatMediaEntry[]; index: number; onIndex: (index: number) => void; onClose: () => void }) {
  const M = t.chat.media;
  const entry = entries[Math.min(index, entries.length - 1)];
  const [size, setSize] = useState<{ ratio: number; width: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const loaded = size !== null;
  const save = useSaveCopy(entry.id);
  const start = useRef<{ x: number; y: number } | null>(null);
  const many = entries.length > 1;
  const hasPrev = index > 0;
  const hasNext = index < entries.length - 1;
  const step = useCallback(
    (delta: -1 | 1) => {
      const next = index + delta;
      if (next >= 0 && next < entries.length) onIndex(next);
    },
    [entries.length, index, onIndex],
  );

  useEffect(() => {
    setSize(null);
    setBroken(false);
    for (const neighbor of [entries[index - 1], entries[index + 1]]) if (neighbor) new Image().src = fileUrl(neighbor.path);
  }, [entries, index]);

  const position = many ? M.position(formatInteger(index + 1), formatInteger(entries.length)) : null;
  const missing = entry.missing || broken;

  return (
    <LightboxShell
      label={M.viewer}
      onClose={onClose}
      onStep={many ? step : undefined}
      leading={
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-foreground" title={entry.name}>
            {entry.name}
          </p>
          <p className="truncate text-[12px] text-muted-foreground tabular-nums">{[formatDateTime(entry.at), entry.bytes ? formatBytes(entry.bytes) : null, position].filter(Boolean).join(" · ")}</p>
        </div>
      }
      actions={
        <>
          {entry.details && (
            <Button
              variant="ghost"
              size="sm"
              className="max-md:hidden"
              onClick={() => {
                const details = entry.details;
                onClose();
                details?.();
              }}
            >
              <Info /> {M.details}
            </Button>
          )}
          {!isRemote && !missing && (
            <Button variant="ghost" size="sm" className="max-md:hidden" onClick={() => void api.archiveReveal(entry.id).catch(() => undefined)}>
              <FolderOpen /> {M.reveal}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={save.run} disabled={save.busy || missing} aria-label={M.downloadNamed(entry.name)} className="max-md:size-11 max-md:rounded-full max-md:bg-card/85 max-md:p-0 max-md:shadow-lg max-md:ring-1 max-md:ring-inset max-md:ring-white/15 max-md:[&_svg]:size-5">
            {save.busy ? <Loader2 className="animate-spin" /> : <Download />}
            <span className="max-md:sr-only">{save.busy ? M.downloading : M.download}</span>
          </Button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center px-20 pb-4 select-none [--stage-pad:10rem] max-md:px-3 max-md:[--stage-pad:1.5rem]"
          aria-description={many ? M.swipeHint : undefined}
          onPointerDown={(e) => {
            start.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            const from = start.current;
            start.current = null;
            if (!from || !many) return;
            const dx = e.clientX - from.x;
            if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - from.y)) step(dx < 0 ? 1 : -1);
          }}
        >
          {many && (
            <Button variant="ghost" size="icon" className="absolute top-1/2 left-4 -translate-y-1/2 max-md:hidden" onClick={() => step(-1)} disabled={!hasPrev} aria-label={M.previous}>
              <ChevronLeft />
            </Button>
          )}
          {missing ? (
            <div role="status" className="flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-card/60 px-6 py-8 text-center ring-1 ring-inset ring-border/70">
              <span className="grid size-12 place-items-center rounded-2xl bg-muted/40 text-muted-foreground ring-1 ring-inset ring-border/60">
                <ImageOff className="size-5" />
              </span>
              <p className="text-[15px] font-medium text-foreground">{M.missingTitle}</p>
              <p className="text-[13px] leading-5 text-muted-foreground">{M.missingBody}</p>
            </div>
          ) : (
            <div className="relative grid max-h-full max-w-full place-items-center">
              {!loaded && (
                <span role="status" className="absolute inset-0 grid place-items-center text-muted-foreground">
                  <Loader2 className="size-6 animate-spin" />
                  <span className="sr-only">{M.loading}</span>
                </span>
              )}
              <img
                key={entry.id}
                src={fileUrl(entry.path)}
                alt={entry.name}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  const vector = /\.svg($|\?)/i.test(entry.path);
                  setSize({ ratio: img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 4 / 3, width: vector || !img.naturalWidth ? 1400 : img.naturalWidth });
                }}
                onError={() => setBroken(true)}
                style={size ? { width: `min(${size.width}px, 1400px, calc(100vw - var(--stage-pad)), calc((100dvh - var(--safe-head) - var(--safe-bottom) - 11rem) * ${size.ratio}))`, aspectRatio: String(size.ratio) } : undefined}
                className={cn("block h-auto rounded-xl object-contain shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-border/70 transition-opacity duration-300", loaded ? "opacity-100" : "size-40 opacity-0")}
              />
            </div>
          )}
          {many && (
            <Button variant="ghost" size="icon" className="absolute top-1/2 right-4 -translate-y-1/2 max-md:hidden" onClick={() => step(1)} disabled={!hasNext} aria-label={M.next}>
              <ChevronRight />
            </Button>
          )}
        </div>
        <div className="flex min-h-12 flex-col items-center justify-center gap-2 px-4 pb-4">
          <SaveNotice save={save} bytes={entry.bytes} className="max-w-xl justify-center text-center" />
          {many && (
            <div className="flex items-center gap-4 md:hidden">
              <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => step(-1)} disabled={!hasPrev} aria-label={M.previous}>
                <ChevronLeft />
              </Button>
              <span className="min-w-14 text-center text-[12.5px] text-muted-foreground tabular-nums">{position}</span>
              <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => step(1)} disabled={!hasNext} aria-label={M.next}>
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      </div>
    </LightboxShell>
  );
}
