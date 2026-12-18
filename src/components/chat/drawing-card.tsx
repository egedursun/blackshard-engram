import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Brush, ImageOff } from "lucide-react";

import { api, fileUrl, type ArchiveItem, type ChatToolBlock } from "@/lib/api";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { ArchiveDetail } from "@/pages/archive/archive-detail";
import { useChatImage, type ChatMediaEntry } from "@/components/chat/chat-media";

const ID = /"drawing_id"\s*:\s*"([0-9a-f]{32})"/;
const MAX_HEIGHT_REM = 22;
const MAX_WIDTH_REM = 34;
const RADIUS = 12;
const STROKE = 2;
const RATIOS: Record<string, number> = {
  landscape: 1280 / 720,
  portrait: 720 / 1280,
  square: 1,
};

export function drawingIdOf(block: ChatToolBlock): string | null {
  if (block.status !== "done") return null;
  return ID.exec(block.result ?? "")?.[1] ?? null;
}

export function subscribeTo<T>(
  listen: (handler: (value: T) => void) => Promise<() => void>,
  handler: (value: T) => void,
) {
  let unlisten: (() => void) | undefined;
  let cancelled = false;
  listen(handler)
    .then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    })
    .catch(() => undefined);
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

function frameWidth(ratio: number): string {
  return `min(100%, ${MAX_WIDTH_REM}rem, ${(MAX_HEIGHT_REM * ratio).toFixed(2)}rem)`;
}

function ratioOf(block: ChatToolBlock): number {
  const orientation = String(
    (block.input as { orientation?: unknown } | null)?.orientation ??
      "landscape",
  );
  return RATIOS[orientation] ?? RATIOS.landscape;
}

function titleOf(block: ChatToolBlock): string {
  const title = (block.input as { title?: unknown } | null)?.title;
  return typeof title === "string" ? title.trim() : "";
}

function outline(w: number, h: number, inset: number, radius: number): string {
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const r = Math.max(0, Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2));
  const mid = w / 2;
  return [
    `M ${mid} ${y0}`,
    `H ${x1 - r}`,
    `A ${r} ${r} 0 0 1 ${x1} ${y0 + r}`,
    `V ${y1 - r}`,
    `A ${r} ${r} 0 0 1 ${x1 - r} ${y1}`,
    `H ${x0 + r}`,
    `A ${r} ${r} 0 0 1 ${x0} ${y1 - r}`,
    `V ${y0 + r}`,
    `A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`,
    "Z",
  ].join(" ");
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) =>
        s && Math.abs(s.w - width) < 0.5 && Math.abs(s.h - height) < 0.5
          ? s
          : { w: width, h: height },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

export function TraceRing({ percent }: { percent: number | null }) {
  const gradient = useId();
  const { ref, size } = useSize<HTMLSpanElement>();
  const dash = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const inset = STROKE / 2 + 0.5;
  const path = size ? outline(size.w, size.h, inset, RADIUS - inset) : null;
  return (
    <span
      ref={ref}
      className="pointer-events-none absolute inset-0"
      aria-hidden="true"
    >
      {size && path && (
        <svg
          className="absolute inset-0 overflow-visible"
          width={size.w}
          height={size.h}
          viewBox={`0 0 ${size.w} ${size.h}`}
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#a78bfa" />
              <stop offset="0.55" stopColor="#22d3ee" />
              <stop offset="1" stopColor="#f472b6" />
            </linearGradient>
          </defs>
          <path
            d={path}
            fill="none"
            stroke="rgba(255,255,255,.09)"
            strokeWidth="1"
          />
          {percent === null ? (
            <path
              d={path}
              fill="none"
              stroke={`url(#${gradient})`}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={100}
              strokeDasharray="12 88"
              className="animate-[trace_2.4s_linear_infinite] [filter:drop-shadow(0_0_3px_rgba(34,211,238,.55))] motion-reduce:animate-none"
            />
          ) : (
            dash > 0 && (
              <path
                d={path}
                fill="none"
                stroke={`url(#${gradient})`}
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={100}
                strokeDasharray={`${dash} ${100 - dash}`}
                className="transition-[stroke-dasharray] duration-700 ease-out [filter:drop-shadow(0_0_3px_rgba(34,211,238,.55))]"
              />
            )
          )}
        </svg>
      )}
    </span>
  );
}

function Caption({
  title,
  muted,
  trailing,
}: {
  title: string;
  muted?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <span className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
      <Brush
        className="size-3.5 shrink-0 text-brand-lavender"
        aria-hidden="true"
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          muted ? "text-muted-foreground" : "text-foreground/90",
        )}
        title={title}
      >
        {title}
      </span>
      {trailing}
    </span>
  );
}

function Pending({
  ratio,
  title,
  label,
  percent,
}: {
  ratio: number;
  title: string;
  label: string;
  percent: number | null;
}) {
  return (
    <div
      role="status"
      aria-label={percent === null ? label : `${label} ${percent}%`}
      className="relative"
      style={{ width: frameWidth(ratio) }}
    >
      <div className="overflow-hidden rounded-xl bg-card/60">
        <div className="relative" style={{ aspectRatio: String(ratio) }}>
          <span className="absolute inset-0 bg-[radial-gradient(120%_90%_at_30%_20%,rgba(139,92,246,.16),transparent_60%),radial-gradient(90%_80%_at_80%_90%,rgba(34,211,238,.10),transparent_60%)]" />
          <span className="absolute inset-0 animate-shimmer bg-[linear-gradient(110deg,transparent_35%,rgba(255,255,255,.045)_50%,transparent_65%)] bg-[length:200%_100%] motion-reduce:animate-none" />
          <span className="absolute inset-0 grid place-items-center p-4">
            <span className="flex flex-col items-center gap-1.5 text-center">
              <span
                className={cn(
                  "font-mono font-semibold text-foreground tabular-nums transition-opacity",
                  ratio < 1 ? "text-[22px]" : "text-[26px]",
                  percent === null && "opacity-0",
                )}
              >
                {percent ?? 0}%
              </span>
              <span className="text-[12px] text-muted-foreground">{label}</span>
            </span>
          </span>
        </div>
        <Caption title={title || label} muted />
      </div>
      <TraceRing percent={percent} />
    </div>
  );
}

function Drawing({
  id,
  ratioHint,
  titleHint,
}: {
  id: string;
  ratioHint: number;
  titleHint: string;
}) {
  const C = t.chat.drawing;
  const [item, setItem] = useState<ArchiveItem | null | undefined>(undefined);
  const [tick, setTick] = useState(0);

  useEffect(
    () =>
      subscribeTo(
        api.onDrawingChanged,
        (change) => change.id === id && setTick((n) => n + 1),
      ),
    [id],
  );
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

  if (item === undefined)
    return (
      <Pending
        ratio={ratioHint}
        title={titleHint}
        label={C.loading}
        percent={100}
      />
    );
  if (item === null) {
    return (
      <div
        className="overflow-hidden rounded-xl bg-card/40 ring-1 ring-inset ring-border/60"
        style={{ width: frameWidth(ratioHint) }}
      >
        <div
          className="grid place-items-center bg-muted/20 text-muted-foreground"
          style={{ aspectRatio: String(ratioHint) }}
        >
          <ImageOff className="size-6" aria-hidden="true" />
        </div>
        <Caption title={C.deleted} muted />
      </div>
    );
  }
  return <DrawingView item={item} ratioHint={ratioHint} />;
}

function DrawingView({ item, ratioHint }: { item: ArchiveItem; ratioHint: number }) {
  const C = t.chat.drawing;
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);
  const entry = useMemo<ChatMediaEntry>(() => ({ id: item.id, name: item.title, path: item.path ?? "", at: item.createdAt, bytes: item.bytes || undefined, missing: item.missing || !item.path || broken, details: () => setOpen(true) }), [item, broken]);
  const viewer = useChatImage(entry);
  const src = item.path ? fileUrl(item.path) : "";
  const ratio =
    item.width && item.height ? item.width / item.height : ratioHint;
  return (
    <>
      <button
        type="button"
        data-chat-media={item.id}
        onClick={entry.missing ? () => setOpen(true) : viewer.open}
        aria-label={C.open(item.title)}
        className="group block cursor-zoom-in overflow-hidden rounded-xl bg-card/60 text-left ring-1 ring-inset ring-border/60 outline-none transition-shadow hover:ring-border focus-visible:ring-2 focus-visible:ring-ring"
        style={{ width: frameWidth(ratio) }}
      >
        <span
          className="relative block overflow-hidden bg-black/25"
          style={{ aspectRatio: String(ratio) }}
        >
          {src && !broken ? (
            <img
              src={src}
              alt={item.title}
              onLoad={() => setLoaded(true)}
              onError={() => setBroken(true)}
              className={cn(
                "size-full object-cover transition-[opacity,transform] duration-700 ease-out group-hover:scale-[1.015]",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-muted-foreground">
              <ImageOff className="size-6" />
            </span>
          )}
        </span>
        <Caption
          title={item.title}
          trailing={
            item.reason === "proactive" ? (
              <span className="shrink-0 text-[11.5px] text-muted-foreground">
                {t.archive.card.proactive}
              </span>
            ) : null
          }
        />
      </button>
      {open && <ArchiveDetail item={item} onClose={() => setOpen(false)} />}
      {viewer.standalone}
    </>
  );
}

function DrawingPending({ block }: { block: ChatToolBlock }) {
  const C = t.chat.drawing;
  const [state, setState] = useState<{
    stage: string;
    progress: number;
  } | null>(null);
  useEffect(
    () =>
      subscribeTo(api.onDrawProgress, (p) =>
        setState({
          stage: p.stage,
          progress: Math.max(0, Math.min(1, p.progress)),
        }),
      ),
    [],
  );
  const label =
    state === null
      ? C.starting
      : state.stage === "load"
        ? C.loadingModel
        : state.stage === "save" || state.stage === "done"
          ? C.finishing
          : C.drawing;
  const percent = state === null ? null : Math.round(state.progress * 100);
  return (
    <Pending
      ratio={ratioOf(block)}
      title={titleOf(block)}
      label={label}
      percent={percent}
    />
  );
}

export const DrawingCard = memo(function DrawingCard({
  block,
}: {
  block: ChatToolBlock;
}) {
  if (block.status === "running") return <DrawingPending block={block} />;
  const id = drawingIdOf(block);
  return id ? (
    <Drawing id={id} ratioHint={ratioOf(block)} titleHint={titleOf(block)} />
  ) : null;
});
