import { memo, useEffect, useRef, useState } from "react";
import { Download, Loader2, Maximize2, Music, Pause, Play, VolumeX } from "lucide-react";

import { api, fileUrl, type ArchiveItem, type ChatToolBlock } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { useExclusive } from "@/components/media-player";
import { subscribeTo, TraceRing } from "@/components/chat/drawing-card";
import { ArchiveDetail } from "@/pages/archive/archive-detail";
import { SaveNotice, useSaveCopy } from "@/components/chat/chat-media";

const ID = /"song_id"\s*:\s*"([0-9a-f]{32})"/;
const WIDTH = "min(100%, 34rem)";

export function songIdOf(block: ChatToolBlock): string | null {
  if (block.status !== "done") return null;
  return ID.exec(block.result ?? "")?.[1] ?? null;
}

function titleOf(block: ChatToolBlock): string {
  const title = (block.input as { title?: unknown } | null)?.title;
  return typeof title === "string" ? title.trim() : "";
}

function Shell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-card/60 ring-1 ring-inset ring-border/60", className)} style={{ width: WIDTH }}>
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_140%_at_0%_0%,rgba(139,92,246,.14),transparent_60%),radial-gradient(70%_120%_at_100%_100%,rgba(34,211,238,.08),transparent_60%)]" aria-hidden="true" />
      <div className="relative">{children}</div>
    </div>
  );
}

function SongPending({ block }: { block: ChatToolBlock }) {
  const C = t.chat.song;
  const [state, setState] = useState<{ stage: string; progress: number } | null>(null);
  useEffect(() => subscribeTo(api.onComposeProgress, (p) => setState({ stage: p.stage, progress: Math.max(0, Math.min(1, p.progress)) })), []);
  const label =
    state === null
      ? C.starting
      : state.stage === "start" || state.stage === "load"
        ? C.loadingModel
        : state.stage === "plan"
          ? C.planning
          : state.stage === "sing"
            ? C.singing
            : state.stage === "mix"
              ? C.mixing
              : C.finishing;
  const percent = state === null ? null : Math.round(state.progress * 100);
  const title = titleOf(block);
  return (
    <div role="status" aria-label={percent === null ? label : `${label} ${percent}%`} className="relative" style={{ width: WIDTH }}>
      <Shell className="ring-0">
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
            <Music className="size-4 animate-pulse motion-reduce:animate-none" />
          </span>
          <span className="min-w-0 flex-1 space-y-1">
            <span className="block truncate text-[13px] font-medium text-foreground/90">{title || label}</span>
            <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <span className="truncate">{label}</span>
              {percent !== null && <span className="font-mono tabular-nums">{percent}%</span>}
            </span>
          </span>
          <span className="flex h-6 shrink-0 items-end gap-[3px]" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="w-[3px] origin-bottom animate-[equalize_1.1s_ease-in-out_infinite] rounded-full bg-gradient-to-t from-brand-violet to-brand-cyan motion-reduce:animate-none" style={{ animationDelay: `${i * 0.13}s`, height: `${40 + ((i * 37) % 60)}%` }} />
            ))}
          </span>
        </div>
      </Shell>
      <TraceRing percent={percent} />
    </div>
  );
}

function Player({ item }: { item: ArchiveItem }) {
  const save = useSaveCopy(item.id);
  const C = t.chat.song;
  const ref = useRef<HTMLAudioElement | null>(null);
  const announce = useExclusive(ref);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState((item.durationMs ?? 0) / 1000);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const src = item.path && !item.missing ? fileUrl(item.path) : "";
  const meta = [item.durationMs !== null ? formatClock(item.durationMs) : null, item.song?.bpm ? t.archive.detail.bpm(item.song.bpm) : null, item.song?.keyscale ?? null].filter(Boolean).join(" · ");

  function toggle() {
    const el = ref.current;
    if (!el || !src) return;
    if (el.paused) void el.play().catch((err: unknown) => err instanceof DOMException && err.name === "NotSupportedError" && setFailed(true));
    else el.pause();
  }

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  return (
    <Shell>
      {src && (
        <audio
          ref={ref}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onPlay={(e) => {
            setPlaying(true);
            announce(e.currentTarget);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => setFailed(true)}
        />
      )}
      <div className="flex items-center gap-3 px-3.5 pt-3 pb-2">
        <button
          type="button"
          onClick={toggle}
          disabled={!src || failed}
          aria-label={playing ? C.pause(item.title) : C.play(item.title)}
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-brand-violet to-brand-cyan text-white shadow-[0_0_18px_-4px_rgba(139,92,246,.7)] outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
        >
          {failed ? <VolumeX className="size-4" /> : playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
        </button>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center gap-2">
            <Music className="size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
            <span className="min-w-0 truncate text-[13px] font-medium text-foreground/90" title={item.title}>
              {item.title}
            </span>
            {item.reason === "proactive" && <span className="shrink-0 text-[11.5px] text-muted-foreground">{t.archive.card.proactive}</span>}
          </span>
          <span className="block truncate text-[12px] text-muted-foreground tabular-nums">{failed ? C.cannotPlay : meta}</span>
        </span>
        <button
          type="button"
          onClick={save.run}
          disabled={save.busy || item.missing}
          aria-label={t.chat.media.downloadNamed(item.title)}
          title={t.chat.media.download}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
        >
          {save.busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
        </button>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={C.open(item.title)}
          title={C.open(item.title)}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Maximize2 className="size-4" />
        </button>
      </div>
      <div className="flex items-center gap-2.5 px-3.5 pb-3">
        <span className="w-9 shrink-0 text-right font-mono text-[11px] text-muted-foreground tabular-nums">{formatClock(current * 1000)}</span>
        <span className="relative h-4 flex-1">
          <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-border/60" aria-hidden="true" />
          <span className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink" style={{ width: `${progress}%` }} aria-hidden="true" />
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={current}
            disabled={!src || failed || duration <= 0}
            aria-label={C.seek}
            onChange={(e) => {
              const el = ref.current;
              const next = Number(e.currentTarget.value);
              setCurrent(next);
              if (el) el.currentTime = next;
            }}
            className="absolute inset-0 w-full cursor-pointer appearance-none bg-transparent outline-none disabled:cursor-default [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-ring"
          />
        </span>
        <span className="w-9 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{formatClock(duration * 1000)}</span>
      </div>
      <SaveNotice save={save} bytes={item.bytes} className="px-3.5 pb-3" />
      {open && <ArchiveDetail item={item} onClose={() => setOpen(false)} />}
    </Shell>
  );
}

function Song({ id, titleHint }: { id: string; titleHint: string }) {
  const C = t.chat.song;
  const [item, setItem] = useState<ArchiveItem | null | undefined>(undefined);
  const [tick, setTick] = useState(0);
  useEffect(() => subscribeTo(api.onSongChanged, (change) => change.id === id && setTick((n) => n + 1)), [id]);
  useEffect(() => {
    let live = true;
    api.archiveItem(id).then(
      (found) => live && setItem(found),
      () => live && setItem(null),
    );
    return () => {
      live = false;
    };
  }, [id, tick]);
  if (item === undefined) {
    return (
      <Shell>
        <div className="flex items-center gap-3 px-3.5 py-3 text-[12.5px] text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" /> {titleHint || C.loading}
        </div>
      </Shell>
    );
  }
  if (item === null) {
    return (
      <Shell>
        <div className="flex items-center gap-3 px-3.5 py-3 text-[12.5px] text-muted-foreground">
          <VolumeX className="size-4" /> {C.deleted}
        </div>
      </Shell>
    );
  }
  return <Player item={item} />;
}

export const SongCard = memo(function SongCard({ block }: { block: ChatToolBlock }) {
  if (block.status === "running") return <SongPending block={block} />;
  const id = songIdOf(block);
  return id ? <Song id={id} titleHint={titleOf(block)} /> : null;
});
