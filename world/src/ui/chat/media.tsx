import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioLines, ChevronLeft, ChevronRight, Download, File, FileText, FileX, Film, ImageOff, Info, Loader2, Maximize2, Music, Package, Pause, Play, RotateCw, VolumeX } from "lucide-react";

import { useLang, useUi } from "../i18n";
import { cn } from "../utils";
import { Button } from "../button";
import { LightboxShell } from "../lightbox-shell";
import { Tip } from "../tip";
import { Dialog, DialogContent, DialogTitle } from "../dialog";
import { DrawingView, gone, SongShell } from "./made-cards";
import { formatBytes as bytesOf, formatClock as clockOf } from "./blackshard/format";

const SWIPE_PX = 48;

export type MadeMeta = { tool: "draw" | "compose"; id?: string | null; orientation?: string | null; title: string; prompt: string | null; style: string | null; lyrics: string | null; width: number | null; height: number | null; length: string | null; bpm: number | null; key: string | null; meter: string | null; seed: number | null; voice?: string | null; bytes?: number | null };

const ProactiveContext = createContext(false);

export const ProactiveProvider = ProactiveContext.Provider;

export function meterOf(meter: string | null): string | null {
  if (!meter) return null;
  return /^\d+$/.test(meter.trim()) ? `${meter.trim()}/4` : meter;
}

export function Unprompted() {
  const t = useUi();
  if (!useContext(ProactiveContext)) return null;
  return (
    <span data-proactive className="shrink-0 text-[11.5px] text-muted-foreground">
      {t.media.proactive}
    </span>
  );
}

const MadeContext = createContext<readonly MadeMeta[]>([]);

export const MadeMetaProvider = MadeContext.Provider;

function fold(text: string): string {
  return text.toLocaleLowerCase("tr-TR").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function sameTitle(a: string, b: string): boolean {
  const x = fold(a);
  const y = fold(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

export function metaFor(list: readonly MadeMeta[], tool: MadeMeta["tool"], name: string): MadeMeta | null {
  const mine = list.filter((m) => m.tool === tool);
  const key = fold(name);
  return mine.find((m) => m.title && (fold(m.title) === key || key.includes(fold(m.title)) || fold(m.title).includes(key))) ?? (mine.length === 1 ? mine[0] : null);
}

function useMade(tool: MadeMeta["tool"], name: string): MadeMeta | null {
  const list = useContext(MadeContext);
  return useMemo(() => metaFor(list, tool, name), [list, tool, name]);
}

export function MadeDetailsDialog({ meta, name, onClose }: { meta: MadeMeta; name: string; onClose: () => void }) {
  const t = useUi();
  const lang = useLang();
  const rows: [string, string | null][] = [
    [t.media.prompt, meta.prompt],
    [t.media.style, meta.style],
    [t.media.size, meta.width && meta.height ? `${meta.width} × ${meta.height}` : null],
    [t.media.length, meta.length],
    [t.media.tempo, meta.bpm ? `${meta.bpm} BPM` : null],
    [t.media.key, meta.key],
    [t.media.meter, meterOf(meta.meter)],
    [t.media.voice, meta.voice ?? null],
    [t.media.fileSize, meta.bytes ? formatBytes(meta.bytes, lang) : null],
    [t.media.seed, meta.seed !== null ? String(meta.seed) : null],
  ];
  const shown = rows.filter((r): r is [string, string] => !!r[1]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[560px]">
        <div data-made-dialog className="max-h-[80vh] overflow-y-auto px-6 py-5 scrollbar-thin">
          <DialogTitle className="pr-10 text-[15px] leading-6 [overflow-wrap:anywhere]">{meta.title || name}</DialogTitle>
          <dl className="mt-4 grid grid-cols-[minmax(80px,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
            {shown.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground/90">{v}</dd>
              </div>
            ))}
          </dl>
          {meta.lyrics && (
            <div className="mt-4 space-y-1.5">
              <p className="text-[12px] text-muted-foreground">{t.media.lyrics}</p>
              <p className="text-[13px] leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground/90">{meta.lyrics}</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function hasDetails(meta: MadeMeta): boolean {
  return [meta.prompt, meta.style, meta.lyrics, meta.length, meta.key, meta.meter, meta.voice].some((v) => !!v) || [meta.width, meta.bpm, meta.seed].some((v) => v !== null) || !!meta.bytes;
}

export function Details({ meta, name }: { meta: MadeMeta; name: string }) {
  const t = useUi();
  const [open, setOpen] = useState(false);
  if (!hasDetails(meta)) return null;
  return (
    <>
      <Tip content={t.media.detailsOf(name)}>
        <button type="button" data-made-details onClick={() => setOpen(true)} aria-label={t.media.detailsOf(name)} className="hit-44 relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Info className="size-4" aria-hidden="true" />
        </button>
      </Tip>
      {open && <MadeDetailsDialog meta={meta} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

export function formatBytes(bytes: number, lang: "tr" | "en" = "en"): string {
  const locale = lang === "tr" ? "tr-TR" : "en-US";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toLocaleString(locale)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function clockSeconds(text: string | null | undefined): number {
  const m = /^(\d+):(\d{2})$/.exec((text ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

export function humanTitle(name: string): string {
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, "");
  if (/\s/.test(base) || !/[-_]/.test(base)) return base;
  const words = base.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}

export function extOf(name: string): string | null {
  const at = name.lastIndexOf(".");
  return at > 0 && at < name.length - 1 ? name.slice(at + 1).toUpperCase() : null;
}

export function iconOf(name: string, mime = "") {
  return kindIcon(kindOf(name, mime));
}

export type MediaEntry = { id: string; url: string; name: string; size?: number; date?: number | null; details?: () => void };

const MediaDate = createContext<number | null>(null);

export const MediaDateProvider = MediaDate.Provider;

export function mediaDate(lang: "tr" | "en", at: number): string {
  return new Date(at).toLocaleString(lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

type Registry = { register: (entry: MediaEntry) => () => void; open: (id: string) => void };

const MediaContext = createContext<Registry | null>(null);

function DownloadAction({ url, name, className }: { url: string; name: string; className?: string }) {
  const t = useUi();
  const save = () => {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  };
  return (
    <Tip content={t.media.downloadNamed(name)}>
      <button
        type="button"
        onClick={save}
        aria-label={t.media.downloadNamed(name)}
        className={cn("grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 max-md:size-10 max-md:rounded-full", className)}
      >
        <Download className="size-4" />
      </button>
    </Tip>
  );
}

export function useGone(url: string | null | undefined, probe: boolean): boolean {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setMissing(false);
    if (!probe || !url) return;
    let on = true;
    void gone(url).then((g) => on && setMissing(g));
    return () => {
      on = false;
    };
  }, [url, probe]);
  return missing;
}

export function FileCard({ url, name, size, mime, note, className, probe = false }: { url?: string | null; name: string; size?: number; mime?: string; note?: string; className?: string; probe?: boolean }) {
  const t = useUi();
  const missing = useGone(url, probe);
  const Icon = kindIcon(kindOf(name, mime));
  const packaged = kindOf(name, mime) === "package";
  const meta = missing ? t.media.missingShort : [extOf(name), size ? bytesOf(size) : null, note ?? (packaged ? t.media.package : null)].filter(Boolean).join(" · ");
  return (
    <div data-file-card data-attachment-card data-file="document" data-missing={missing || undefined} className={cn("w-full max-w-md space-y-1.5", className)}>
      <div className={cn("flex items-center gap-3 rounded-xl bg-background/40 px-3 py-2.5 ring-1 ring-inset", missing ? "ring-border/50" : "ring-border/70")}>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset", missing ? "bg-muted/40 text-muted-foreground ring-border/60" : "bg-brand-violet/10 text-brand-lavender ring-brand-violet/25")}>
          {missing ? <FileX className="size-4" /> : <Icon className="size-4" />}
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span data-file-name className={cn("block truncate text-[13.5px] font-medium", missing ? "text-muted-foreground" : "text-foreground/90")} title={name}>
            {name}
          </span>
          {meta && <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">{meta}</span>}
        </span>
        {url && !missing && <DownloadAction url={url} name={name} />}
      </div>
    </div>
  );
}

type AttachmentKind = "image" | "document" | "video" | "audio" | "package" | "file";

const PACKAGES = ["ZIP", "GZ", "TAR", "7Z", "RAR", "TGZ"];
const DOCUMENTS = ["PDF", "TXT", "MD", "MARKDOWN", "DOC", "DOCX", "ODT", "RTF", "CSV", "TSV", "XLS", "XLSX", "ODS", "PPT", "PPTX", "ODP", "JSON", "HTML", "HTM", "XML", "YAML", "YML", "EPUB"];

export function kindOf(name: string, mime?: string): AttachmentKind {
  const ext = extOf(name) ?? "";
  const type = mime ?? "";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (PACKAGES.includes(ext)) return "package";
  if (DOCUMENTS.includes(ext) || type.startsWith("text/") || type === "application/pdf") return "document";
  return "file";
}

function kindIcon(kind: AttachmentKind) {
  return kind === "package" ? Package : kind === "file" ? File : kind === "video" ? Film : kind === "audio" ? AudioLines : FileText;
}

function MediaName({ url, name, size, kind }: { url: string; name: string; size?: number; kind: AttachmentKind }) {
  const Icon = kindIcon(kind);
  return (
    <span className="flex min-w-0 items-center gap-2 px-0.5 text-[11.5px] text-muted-foreground">
      <Icon className="size-3.5 shrink-0 text-brand-lavender" />
      <span className="min-w-0 truncate" title={name}>
        {name}
      </span>
      {size ? <span className="shrink-0 tabular-nums">· {bytesOf(size)}</span> : null}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        <DownloadAction url={url} name={name} />
      </span>
    </span>
  );
}

function MissingTile({ name, className, onRetry }: { name: string; className?: string; onRetry?: () => void }) {
  const t = useUi();
  return (
    <span data-image-state={onRetry ? "broken" : undefined} className={cn("flex w-full max-w-sm items-start gap-3 rounded-xl bg-muted/20 px-3.5 py-3 text-left ring-1 ring-inset ring-border/60", className)}>
      <ImageOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 space-y-0.5">
        <span className="block truncate text-[13px] font-medium text-foreground/85" title={name}>
          {name}
        </span>
        <span className="block text-[12px] leading-5 text-muted-foreground">{onRetry ? t.media.imageFailed : t.media.missingTitle}</span>
        {onRetry && (
          <button type="button" data-action="image-retry" onClick={onRetry} className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md text-[12px] font-medium text-foreground/85 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCw className="size-3.5" aria-hidden="true" />
            {t.media.retry}
          </button>
        )}
      </span>
    </span>
  );
}

export function MediaProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, MediaEntry>());
  const root = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<MediaEntry[] | null>(null);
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
        const ordered = order.filter((key) => !seen.has(key) && seen.add(key)).map((key) => entries.current.get(key)).filter((e): e is MediaEntry => e !== undefined);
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
      {list && <Lightbox entries={list} index={index} onIndex={setIndex} onClose={() => setList(null)} />}
    </MediaContext.Provider>
  );
}

export const LIGHTBOX_MAX_PX = 1400;
export const LIGHTBOX_MIN_PX = 720;

export function useMedia(entry: MediaEntry): { open: () => void; standalone: ReactNode } {
  const registry = useContext(MediaContext);
  const [alone, setAlone] = useState(false);
  const latest = useRef(entry);
  latest.current = entry;
  const key = `${entry.id}|${entry.url}|${entry.name}|${entry.details ? 1 : 0}`;
  useEffect(() => (registry ? registry.register(latest.current) : undefined), [registry, key]);
  const open = useCallback(() => (registry ? registry.open(latest.current.id) : setAlone(true)), [registry]);
  return { open, standalone: alone ? <Lightbox entries={[entry]} index={0} onIndex={() => undefined} onClose={() => setAlone(false)} /> : null };
}

export const IMAGE_EAGER_MS = 3_000;
export const IMAGE_STALL_MS = 20_000;

export function retried(url: string, attempt: number): string {
  if (!attempt || url.startsWith("blob:") || url.startsWith("data:")) return url;
  return `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}`;
}

export const ChatImage = memo(function ChatImage({ id, url, fallback, name, size, className, imageClassName, waitingClassName, onBroken }: { id: string; url: string; fallback?: string; name: string; size?: number; className?: string; imageClassName?: string; waitingClassName?: string; onBroken?: (stalled: boolean) => void }) {
  const t = useUi();
  const [broken, setBroken] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [eagerSrc, setEagerSrc] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [fell, setFell] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const shown = retried(fell && fallback ? fallback : url, attempt);
  const loaded = loadedSrc === shown;
  const eager = eagerSrc === shown;
  const date = useContext(MediaDate);
  const entry = useMemo(() => ({ id, url: fell && fallback ? fallback : url, name, size, date }), [id, url, fallback, fell, name, size, date]);
  const { open, standalone } = useMedia(entry);
  const reported = useRef(onBroken);
  reported.current = onBroken;
  const fail = useCallback(
    (stalled: boolean) => {
      if (!stalled && fallback && !fell && fallback !== url) {
        setFell(true);
        return;
      }
      setBroken(true);
      reported.current?.(stalled);
    },
    [fallback, fell, url],
  );
  useEffect(() => {
    const el = box.current;
    const Observer = el?.ownerDocument.defaultView?.IntersectionObserver;
    if (!el || loaded || broken || typeof Observer !== "function") return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const seen = new Observer((items) => {
      if (!items.some((i) => i.isIntersecting)) return;
      seen.disconnect();
      timers.push(setTimeout(() => setEagerSrc(shown), IMAGE_EAGER_MS));
      timers.push(setTimeout(() => fail(true), IMAGE_STALL_MS));
    });
    seen.observe(el);
    return () => {
      seen.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [shown, loaded, broken, fail]);
  if (broken)
    return (
      <MissingTile
        name={name}
        className={className}
        onRetry={() => {
          setBroken(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  return (
    <>
      <button
        ref={box}
        type="button"
        data-chat-media={id}
        data-image-state={loaded ? "ready" : "loading"}
        onClick={open}
        aria-label={t.media.enlarge(name)}
        aria-busy={!loaded || undefined}
        className={cn("group relative block w-fit cursor-zoom-in overflow-hidden rounded-xl bg-background/60 ring-1 ring-inset ring-border/70 outline-none transition-shadow hover:ring-border focus-visible:ring-2 focus-visible:ring-ring", !loaded && "animate-pulse motion-reduce:animate-none", className)}
      >
        <img
          key={shown}
          data-file="image"
          src={shown}
          alt={name}
          loading={eager ? "eager" : "lazy"}
          draggable={false}
          onLoad={() => setLoadedSrc(shown)}
          onError={() => fail(false)}
          className={cn("block object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]", imageClassName ?? "max-h-80 max-w-full", !loaded && waitingClassName)}
        />
        {!loaded && <Loader2 data-image-wait className="pointer-events-none absolute top-1/2 left-1/2 size-4 -translate-x-1/2 -translate-y-1/2 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />}
      </button>
      {standalone}
    </>
  );
});

export function DrawingCard({ id, url, name, size }: { id: string; url: string; name: string; size?: number }) {
  const meta = useMade("draw", name);
  const title = meta?.title || humanTitle(name);
  return <DrawingView id={id} url={url} title={title} ratio={meta?.width && meta.height ? meta.width / meta.height : null} meta={meta} size={size} source="file" />;
}

let playing: HTMLMediaElement | null = null;

export function unplayable(err: unknown): boolean {
  return err instanceof DOMException && err.name === "NotSupportedError";
}

export function exclusive(el: HTMLMediaElement): void {
  if (playing && playing !== el) playing.pause();
  playing = el;
}

export function AudioPlayer({ url, name, size, className, autoPlay = false }: { url: string; name: string; size?: number; className?: string; autoPlay?: boolean }) {
  const t = useUi();
  const ref = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  useEffect(() => {
    if (autoPlay && url) void ref.current?.play().catch(() => undefined);
  }, [autoPlay, url]);
  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play().catch((err: unknown) => unplayable(err) && setFailed(true));
    else el.pause();
  };
  return (
    <div data-audio-player data-attachment-card className={cn("w-full max-w-lg space-y-1.5", className)}>
      <MediaName url={url} name={name} size={size} kind="audio" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-background/50 px-3 py-2 ring-1 ring-inset ring-border/70">
        <audio
          ref={ref}
          src={url}
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onPlay={(e) => {
            exclusive(e.currentTarget);
            setOn(true);
          }}
          onPause={() => setOn(false)}
          onEnded={() => setOn(false)}
          onError={() => setFailed(true)}
        />
        <button
          type="button"
          onClick={toggle}
          disabled={failed}
          aria-label={on ? t.attachments.pause : t.attachments.play}
          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
        >
          {on ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
        </button>
        {failed ? (
          <span className="text-[12.5px] text-muted-foreground">{t.attachments.cannotPlay}</span>
        ) : (
          <>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(current, duration || 0)}
              onChange={(e) => {
                if (ref.current) ref.current.currentTime = Number(e.target.value);
              }}
              disabled={!duration}
              aria-label={t.attachments.seek}
              aria-valuetext={`${clockOf(current * 1000)} / ${clockOf(duration * 1000)}`}
              className="h-1 min-w-[4.5rem] flex-1 cursor-pointer accent-[var(--brand-violet)]"
            />
            <span className="ml-auto shrink-0 text-[12px] text-muted-foreground tabular-nums">
              {clockOf(current * 1000)} / {clockOf(duration * 1000)}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function VideoDialog({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const t = useUi();
  const [failed, setFailed] = useState(false);
  return (
    <LightboxShell
      label={t.media.videoViewer}
      onClose={onClose}
      leading={
        <p className="min-w-0 text-[14px] font-medium [overflow-wrap:anywhere] text-foreground" title={name}>
          {name}
        </p>
      }
      actions={
        <Button asChild variant="outline" size="sm">
          <a href={url} download={name} aria-label={t.media.downloadNamed(name)}>
            <Download /> {t.media.download}
          </a>
        </Button>
      }
    >
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-8">
        {failed ? (
          <p role="status" className="max-w-sm text-center text-[14px] leading-6 text-muted-foreground">
            {t.media.videoFailed}
          </p>
        ) : (
          <video
            data-video-player
            src={url}
            controls
            autoPlay
            playsInline
            onPlay={(e) => exclusive(e.currentTarget)}
            onError={() => setFailed(true)}
            className="max-h-[calc(100vh-9rem)] max-w-[min(1400px,calc(100vw-4rem))] rounded-xl bg-black shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </div>
    </LightboxShell>
  );
}

export function VideoCard({ url, name, size, className }: { url: string; name: string; size?: number; className?: string }) {
  const t = useUi();
  const [open, setOpen] = useState(false);
  const [thumb, setThumb] = useState(true);
  return (
    <div data-video-card data-attachment-card className={cn("w-full max-w-sm space-y-1.5", className)}>
      <MediaName url={url} name={name} size={size} kind="video" />
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t.media.playVideo(name)}
        title={t.media.playVideo(name)}
        className="group relative cursor-pointer overflow-hidden rounded-lg bg-black/60 ring-1 ring-inset ring-border/70 outline-none focus-visible:ring-2 focus-visible:ring-ring aspect-video w-full"
      >
        {thumb ? (
          <video src={`${url}#t=0.1`} preload="metadata" muted playsInline onError={() => setThumb(false)} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        ) : (
          <span className="grid size-full place-items-center bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15">
            <Film className="size-7 text-white/70" />
          </span>
        )}
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-10 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/25 backdrop-blur-sm transition-transform group-hover:scale-110">
            <Play className="size-4 translate-x-px" />
          </span>
        </span>
      </button>
      {open && <VideoDialog url={url} name={name} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function SongCard({ url, name, size, seconds, meta: given, fromRecord = false }: { url: string; name: string; size?: number; seconds?: number; meta?: MadeMeta | null; fromRecord?: boolean }) {
  const t = useUi();
  const ref = useRef<HTMLAudioElement>(null);
  const [armed, setArmed] = useState(false);
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [current, setCurrent] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const found = useMade("compose", name);
  const meta = given === undefined ? found : given;
  const duration = loaded || (seconds && seconds > 0 ? seconds : clockSeconds(meta?.length));
  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (!armed) {
      el.src = url;
      setArmed(true);
    }
    if (el.paused) void el.play().catch((err: unknown) => unplayable(err) && broke());
    else el.pause();
  };
  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  const title = meta?.title || humanTitle(name);
  const broke = () => {
    setFailed(true);
    void gone(url).then(setMissing);
  };
  if (missing) {
    return (
      <span data-song data-missing className="my-3 block w-full max-w-md">
        <SongShell>
          <span className="flex items-center gap-3 px-3.5 py-3 text-[12.5px] text-muted-foreground">
            <VolumeX className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{fromRecord ? t.song.deleted : `${title} · ${t.media.missingShort}`}</span>
          </span>
        </SongShell>
      </span>
    );
  }
  const [opened, setOpened] = useState(false);
  const save = () => {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  };
  const ms = duration > 0 ? duration * 1000 : null;
  const line = meta ? [ms !== null ? clockOf(ms) : null, meta.bpm ? `${meta.bpm} BPM` : null, meta.key ?? null] : [extOf(name), size ? bytesOf(size) : null];
  return (
    <div data-song data-attachment-card data-file="audio" data-song-armed={armed ? "" : undefined} className="my-3 w-full">
      <SongShell>
        <audio
          ref={ref}
          preload="none"
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLoaded(e.currentTarget.duration)}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onPlay={(e) => {
            exclusive(e.currentTarget);
            setOn(true);
          }}
          onPause={() => setOn(false)}
          onEnded={() => setOn(false)}
          onError={() => armed && broke()}
        />
        <div className="flex items-center gap-3 px-3.5 pt-3 pb-2">
          <button
            type="button"
            onClick={toggle}
            disabled={failed}
            aria-label={on ? t.media.pause(title) : t.media.play(title)}
            className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground shadow-[0_0_18px_-4px_rgba(139,92,246,.7)] outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
          >
            {failed ? <VolumeX className="size-4" /> : on ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
          </button>
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="flex items-center gap-2">
              <Music className="size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
              <span className="min-w-0 truncate text-[13px] font-medium text-foreground/90" title={title}>
                {title}
              </span>
              <Unprompted />
            </span>
            <span className="block truncate text-[12px] text-muted-foreground tabular-nums">{failed ? t.media.cannotPlay : line.filter(Boolean).join(" · ")}</span>
          </span>
          <button
            type="button"
            onClick={save}
            aria-label={t.media.downloadNamed(title)}
            title={t.media.download}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="size-4" />
          </button>
          {meta && (
            <button
              type="button"
              onClick={() => setOpened(true)}
              aria-label={t.song.open(title)}
              title={t.song.open(title)}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Maximize2 className="size-4" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2.5 px-3.5 pb-3">
          <span className="w-9 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{clockOf(current * 1000)}</span>
          <span className="relative h-4 flex-1">
            <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-border/60" aria-hidden="true" />
            <span className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink" style={{ width: `${progress}%` }} aria-hidden="true" />
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={current}
              disabled={failed || duration <= 0}
              aria-label={t.media.seek}
              onChange={(e) => {
                const el = ref.current;
                const next = Number(e.currentTarget.value);
                setCurrent(next);
                if (el) el.currentTime = next;
              }}
              className="absolute inset-0 w-full cursor-pointer appearance-none bg-transparent outline-none disabled:cursor-default [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-ring"
            />
          </span>
          <span className="w-9 shrink-0 text-[11px] text-muted-foreground tabular-nums">{clockOf(duration * 1000)}</span>
        </div>
        {opened && meta && <MadeDetailsDialog meta={meta} name={title} onClose={() => setOpened(false)} />}
      </SongShell>
    </div>
  );
}

function Lightbox({ entries, index, onIndex, onClose }: { entries: MediaEntry[]; index: number; onIndex: (index: number) => void; onClose: () => void }) {
  const t = useUi();
  const lang = useLang();
  const entry = entries[Math.min(index, entries.length - 1)];
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const many = entries.length > 1;
  const step = useCallback(
    (delta: -1 | 1) => {
      const next = index + delta;
      if (next >= 0 && next < entries.length) onIndex(next);
    },
    [entries.length, index, onIndex],
  );
  const [size, setSize] = useState<{ ratio: number; width: number } | null>(null);
  useEffect(() => {
    setLoaded(false);
    setBroken(false);
    setSize(null);
    for (const n of [entries[index - 1], entries[index + 1]]) if (n) new Image().src = n.url;
  }, [entries, index]);
  const position = many ? t.media.position(index + 1, entries.length) : null;
  return (
    <LightboxShell
      label={t.media.viewer}
      onClose={onClose}
      onStep={many ? step : undefined}
      leading={
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-foreground" title={entry.name}>
            {entry.name}
          </p>
          <p data-lightbox-meta className="text-[12px] [overflow-wrap:anywhere] text-muted-foreground tabular-nums">{[entry.date ? mediaDate(lang, entry.date) : null, entry.size ? formatBytes(entry.size, lang) : null, position].filter(Boolean).join(" · ")}</p>
        </div>
      }
      actions={
        <>
          {entry.details && (
            <Button
              variant="ghost"
              size="sm"
              data-lightbox-details
              onClick={() => {
                const details = entry.details;
                onClose();
                details?.();
              }}
            >
              <Info /> {t.media.details}
            </Button>
          )}
          {!broken && (
            <Button asChild variant="outline" size="sm">
              <a href={entry.url} download={entry.name} aria-label={t.media.downloadNamed(entry.name)}>
                <Download /> {t.media.download}
              </a>
            </Button>
          )}
        </>
      }
    >
      <div
        className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center px-20 pb-8 select-none"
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
          <Button variant="ghost" size="icon" className="absolute top-1/2 left-4 -translate-y-1/2" onClick={() => step(-1)} disabled={index === 0} aria-label={t.media.previous}>
            <ChevronLeft />
          </Button>
        )}
        {broken ? (
          <div role="status" className="flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-card/60 px-6 py-8 text-center ring-1 ring-inset ring-border/70">
            <ImageOff className="size-5 text-muted-foreground" aria-hidden="true" />
            <p className="text-[15px] font-medium text-foreground">{t.media.missingTitle}</p>
            <p className="text-[13px] leading-5 text-muted-foreground">{t.media.missingBody}</p>
          </div>
        ) : (
          <div className="relative grid max-h-full max-w-full place-items-center">
            {!loaded && (
              <span role="status" className="absolute inset-0 grid place-items-center text-muted-foreground">
                <Loader2 className="size-6 animate-spin" aria-hidden="true" />
                <span className="sr-only">{t.media.loading}</span>
              </span>
            )}
            <img
              key={entry.id}
              src={entry.url}
              alt={entry.name}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget;
                const vector = /\.svg($|\?)/i.test(entry.url) || /svg/.test(entry.name);
                setSize({ ratio: img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 4 / 3, width: vector || !img.naturalWidth ? LIGHTBOX_MAX_PX : Math.max(img.naturalWidth, LIGHTBOX_MIN_PX) });
                setLoaded(true);
              }}
              onError={() => setBroken(true)}
              data-lightbox-image
              data-lightbox-width={size?.width}
              data-lightbox-ratio={size?.ratio}
              style={size ? { width: `min(${size.width}px, ${LIGHTBOX_MAX_PX}px, calc(100vw - 10rem), calc((100vh - 9rem) * ${size.ratio}))`, aspectRatio: String(size.ratio) } : undefined}
              className={cn("block h-auto rounded-xl object-contain shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-border/70 transition-opacity duration-300", loaded ? "opacity-100" : "size-40 opacity-0")}
            />
          </div>
        )}
        {many && (
          <Button variant="ghost" size="icon" className="absolute top-1/2 right-4 -translate-y-1/2" onClick={() => step(1)} disabled={index === entries.length - 1} aria-label={t.media.next}>
            <ChevronRight />
          </Button>
        )}
      </div>
    </LightboxShell>
  );
}

const SHOWN_IMAGE = /^image\/(png|jpe?g|gif|webp)$/;
const SHOWN_VIDEO = /^video\/(mp4|webm|ogg|quicktime)$/;
const SHOWN_AUDIO = /^audio\//;

export function fileKind(mime: string): "image" | "video" | "audio" | "file" {
  if (SHOWN_IMAGE.test(mime)) return "image";
  if (SHOWN_VIDEO.test(mime)) return "video";
  if (SHOWN_AUDIO.test(mime)) return "audio";
  return "file";
}

export type StackedFile = { key: string; url: string; preview?: string | null; name: string; size: number; mime: string; note?: string; onBroken?: (stalled: boolean) => void };

export const SENT_WAITING = "min-w-24";

export const SENT_IMAGE = "h-28 max-w-[220px] max-md:h-24 max-md:max-w-[9rem]";
export const RECEIVED_IMAGE = "max-h-80 min-h-24 min-w-24 max-w-[28rem] object-contain max-md:max-w-[16rem]";

export function FileStack({ files, side, label, autoPlay = false }: { files: readonly StackedFile[]; side: "sent" | "received"; label?: string; autoPlay?: boolean }) {
  if (!files.length) return null;
  const firstAudio = files.find((f) => fileKind(f.mime) === "audio");
  const sent = side === "sent";
  return (
    <ul data-sent={sent || undefined} data-received={!sent || undefined} aria-label={label} className={sent ? "flex max-w-[80%] flex-wrap justify-end gap-2" : "flex flex-col gap-2"}>
      {files.map((f) => {
        const kind = fileKind(f.mime);
        return (
          <li key={f.key} data-sent-file={sent ? kind : undefined} data-received-file={sent ? undefined : kind} className={kind === "image" ? "min-w-0" : sent ? (kind === "video" ? "w-full max-w-xs" : "w-full max-w-sm") : "w-full max-w-[340px]"}>
            {kind === "image" ? (
              <ChatImage id={f.key} url={f.preview ?? f.url} fallback={f.preview ? f.url : undefined} name={f.name} size={f.size} imageClassName={sent ? SENT_IMAGE : RECEIVED_IMAGE} waitingClassName={sent ? SENT_WAITING : undefined} onBroken={f.onBroken} />
            ) : kind === "video" ? (
              <VideoCard url={f.url} name={f.name} size={f.size} />
            ) : kind === "audio" ? (
              <AudioPlayer url={f.url} name={f.name} size={f.size} autoPlay={autoPlay && f === firstAudio} />
            ) : (
              <FileCard url={f.url} name={f.name} size={f.size} mime={f.mime} note={f.note} className="my-0" />
            )}
          </li>
        );
      })}
    </ul>
  );
}
