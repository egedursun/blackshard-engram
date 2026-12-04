import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "@/lib/utils";

const BAR_PX = 2;
const GAP_PX = 2;

function fitPeaks(peaks: number[], count: number): number[] {
  if (count <= 0 || peaks.length <= count) return peaks;
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * peaks.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / count));
    let max = 0;
    for (let j = start; j < end; j++) max = Math.max(max, peaks[j]);
    out[i] = max;
  }
  return out;
}

interface Props {
  peaks: number[];
  progress: number;
  onSeek?: (fraction: number) => void;
  label: string;
  className?: string;
}

export function PeakWave({ peaks, progress, onSeek, label, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const interactive = Boolean(onSeek);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const bars = useMemo(() => {
    if (width <= 0) return [];
    return fitPeaks(peaks, Math.floor((width + GAP_PX) / (BAR_PX + GAP_PX)));
  }, [peaks, width]);

  function fractionFrom(clientX: number) {
    const el = ref.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!interactive) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onSeek?.(fractionFrom(e.clientX));
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (interactive && dragging.current) onSeek?.(fractionFrom(e.clientX));
  }

  function onPointerUp() {
    dragging.current = false;
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!interactive) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const targets: Record<string, number> = {
      ArrowRight: progress + step,
      ArrowUp: progress + step,
      ArrowLeft: progress - step,
      ArrowDown: progress - step,
      Home: 0,
      End: 1,
    };
    if (!(e.key in targets)) return;
    e.preventDefault();
    onSeek?.(Math.min(1, Math.max(0, targets[e.key])));
  }

  const playedBars = progress * bars.length;

  return (
    <div
      ref={ref}
      role={interactive ? "slider" : "img"}
      aria-label={label}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? 100 : undefined}
      aria-valuenow={interactive ? Math.round(progress * 100) : undefined}
      tabIndex={interactive ? 0 : -1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      className={cn(
        "flex h-16 w-full min-w-0 items-center gap-[2px] overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
        interactive ? "cursor-pointer select-none" : "",
        className,
      )}
    >
      {bars.map((p, i) => {
        const played = i < playedBars;
        const h = Math.max(0.06, p);
        return (
          <span
            key={i}
            className={cn(
              "min-w-[2px] flex-1 rounded-full transition-colors duration-150",
              played ? "bg-gradient-to-t from-brand-violet to-brand-cyan" : "bg-foreground/25",
            )}
            style={{ height: `${Math.round(h * 100)}%` }}
          />
        );
      })}
    </div>
  );
}
