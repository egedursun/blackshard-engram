import { useEffect, useRef, useState } from "react";
import { Hand, Loader2, MousePointer2, RotateCcw } from "lucide-react";

import { convertFileSrc } from "@/lib/api";
import { isPreview } from "@/lib/preview-flag";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";
import { t } from "@/i18n";
import { Text } from "@/components/ui/typography";

export interface ExpressionTrack {
  names: string[];
  frames: { weights: number[] }[];
}

export interface AvatarDriver {
  track: ExpressionTrack | null;
  audio: HTMLAudioElement | null;
}

type Renderer = { dispose: () => void };

const FPS = 30;
const FACE_TARGET_Y = 1.655;
const CAMERA_Y = 1.675;
const CAMERA_DISTANCE = 0.6;

type Vector = { set: (x: number, y: number, z: number) => void };
type Controls = {
  target: Vector;
  update: () => void;
  stopListenToKeyEvents?: () => void;
  enablePan?: boolean;
  enableKeys?: boolean;
  minDistance?: number;
  maxDistance?: number;
  minPolarAngle?: number;
  maxPolarAngle?: number;
  minAzimuthAngle?: number;
  maxAzimuthAngle?: number;
};
type FramedViewer = {
  camera?: { position: Vector };
  controls?: Controls;
  perspectiveControls?: Controls;
  orthographicControls?: Controls;
};

function configureControls(viewer: FramedViewer) {
  for (const controls of [viewer.perspectiveControls, viewer.orthographicControls, viewer.controls]) {
    if (!controls) continue;
    try {
      controls.stopListenToKeyEvents?.();
    } catch {
      continue;
    }
    controls.enablePan = false;
    controls.enableKeys = false;
    controls.minDistance = 0.32;
    controls.maxDistance = 1.2;
    controls.minPolarAngle = Math.PI * 0.32;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.minAzimuthAngle = -Math.PI * 0.42;
    controls.maxAzimuthAngle = Math.PI * 0.42;
  }
}

function frameFace(renderer: Renderer, alive: () => boolean = () => true, tries = 0) {
  if (!alive()) return;
  const viewer = (renderer as unknown as { viewer?: FramedViewer }).viewer;
  if (viewer) configureControls(viewer);
  if (!viewer?.camera) {
    if (tries < 50) window.setTimeout(() => frameFace(renderer, alive, tries + 1), 100);
    return;
  }
  viewer.camera.position.set(0, CAMERA_Y, CAMERA_DISTANCE);
  viewer.controls?.target.set(0, FACE_TARGET_Y, 0);
  viewer.controls?.update();
}

export function FaceAvatar({
  packagePath,
  version,
  driver,
  className,
  compact,
  onStateChange,
}: {
  packagePath: string;
  version: number;
  driver?: React.MutableRefObject<AvatarDriver>;
  className?: string;
  compact?: boolean;
  onStateChange?: (state: "loading" | "ready" | "error") => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [progress, setProgress] = useState(0);
  const [reason, setReason] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const rendererRef = useRef<Renderer | null>(null);
  const onStateRef = useRef(onStateChange);
  onStateRef.current = onStateChange;

  useEffect(() => {
    onStateRef.current?.(state);
  }, [state]);
  const resetView = () => {
    if (rendererRef.current) frameFace(rendererRef.current);
  };
  const settling = state === "ready" && progress < 1;

  useEffect(() => {
    const shield = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        event.stopPropagation();
      }
    };
    document.addEventListener("keydown", shield);
    return () => document.removeEventListener("keydown", shield);
  }, []);

  useEffect(() => {
    if (isPreview || !packagePath) {
      setState("error");
      return;
    }
    let cancelled = false;
    let renderer: Renderer | null = null;
    let canvas: HTMLCanvasElement | null = null;
    setState("loading");
    setProgress(0);
    setReason(null);
    setContextLost(false);
    const container = containerRef.current;
    if (!container) return;
    const originalError = console.error;
    const captured: string[] = [];
    const patchedError = (...args: unknown[]) => {
      captured.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(" "));
      originalError(...args);
    };
    console.error = patchedError;
    const onWindowError = (event: ErrorEvent) => captured.push(event.message);
    const onRejection = (event: PromiseRejectionEvent) => captured.push(String((event.reason as Error)?.message ?? event.reason));
    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onRejection);
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      if (console.error === patchedError) console.error = originalError;
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (cancelled) return;
      setContextLost(true);
      setReason(null);
      setState("error");
    };
    const onContextRestored = () => {
      if (!cancelled) setAttempt((a) => a + 1);
    };
    const restoreTimer = { id: 0 };

    void (async () => {
      try {
        const lib = await import("gaussian-splat-renderer-for-lam");
        if (cancelled) return;
        const url = `${convertFileSrc(packagePath)}?v=${version}`;
        const created = (await lib.GaussianSplatRenderer.getInstance(container, url, {
          getChatState: () => "Idle",
          getExpressionData: () => {
            const current = driver?.current;
            if (!current?.track || !current.audio || current.audio.paused) return {};
            const index = Math.min(current.track.frames.length - 1, Math.floor(current.audio.currentTime * FPS));
            const frame = current.track.frames[index];
            if (!frame) return {};
            const out: Record<string, number> = {};
            current.track.names.forEach((name, i) => {
              out[name] = frame.weights[i] ?? 0;
            });
            return out;
          },
          backgroundColor: "0x0e0c1f",
          alpha: 0,
          loadProgress: (p: number) => !cancelled && setProgress(p),
        })) as Renderer | undefined;
        if (cancelled) {
          created?.dispose();
          return;
        }
        if (!created) {
          setReason(captured[captured.length - 1] ?? null);
          setState("error");
          return;
        }
        renderer = created;
        rendererRef.current = created;
        canvas = container.querySelector("canvas");
        canvas?.addEventListener("webglcontextlost", onContextLost);
        canvas?.addEventListener("webglcontextrestored", onContextRestored);
        frameFace(created, () => !cancelled);
        setState("ready");
      } catch (error) {
        if (!cancelled) {
          setReason(error instanceof Error ? error.message : String(error));
          setState("error");
        }
      } finally {
        restoreTimer.id = window.setTimeout(restore, 3000);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(restoreTimer.id);
      restore();
      canvas?.removeEventListener("webglcontextlost", onContextLost);
      canvas?.removeEventListener("webglcontextrestored", onContextRestored);
      rendererRef.current = null;
      renderer?.dispose();
      container.querySelectorAll("canvas").forEach((c) => c.remove());
    };
  }, [packagePath, version, driver, attempt]);

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl",
        compact && state === "error" ? "bg-transparent" : "bg-[radial-gradient(120%_90%_at_50%_10%,color-mix(in_oklab,var(--brand-violet)_18%,transparent),transparent_70%)] bg-card/40 ring-1 ring-inset ring-border/70",
        className,
      )}
    >
      <div
        ref={containerRef}
        onDoubleClick={resetView}
        className={cn("absolute inset-0 [&_canvas]:!h-full [&_canvas]:!w-full", state === "ready" && "cursor-grab active:cursor-grabbing")}
      />
      {state === "ready" && !compact && (
        <>
          <button
            type="button"
            onClick={resetView}
            className="absolute top-3 right-3 flex cursor-pointer items-center gap-1.5 rounded-lg bg-black/45 px-2.5 py-1.5 text-[12px] font-medium text-white/90 ring-1 ring-inset ring-white/10 backdrop-blur-md outline-none transition-colors hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="size-3.5" /> {t.face.avatar.resetView}
          </button>
          <div
            aria-label={t.face.avatar.controlsLabel}
            className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 rounded-xl bg-black/45 px-3 py-2 text-[11.5px] text-white/85 ring-1 ring-inset ring-white/10 backdrop-blur-md"
          >
            <span className="flex items-center gap-1.5">
              <MousePointer2 className="size-3.5" /> {t.face.avatar.drag}
            </span>
            <span className="flex items-center gap-1.5">
              <Hand className="size-3.5" /> {t.face.avatar.zoom}
            </span>
            <span className="flex items-center gap-1.5">
              <RotateCcw className="size-3.5" /> {t.face.avatar.doubleClick}
            </span>
          </div>
        </>
      )}
      {settling && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className={cn("animate-spin text-brand-cyan", compact ? "size-5" : "size-6")} />
            {!compact && (
              <Text variant="caption" className="tabular-nums">
                {t.face.avatar.loading} · {formatPercent(progress * 100)}
              </Text>
            )}
          </div>
        </div>
      )}
      {state !== "ready" && compact && state === "loading" && (
        <div className="absolute inset-0 grid place-items-center">
          <Loader2 className="size-5 animate-spin text-brand-cyan" />
        </div>
      )}
      {state !== "ready" && !compact && (
        <div className="absolute inset-0 grid place-items-center">
          {state === "loading" ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="size-6 animate-spin text-brand-cyan" />
              <Text variant="caption" className="tabular-nums">
                {t.face.avatar.loading}
                {progress > 0 ? ` · ${formatPercent(progress * 100)}` : ""}
              </Text>
            </div>
          ) : (
            <div className="flex max-w-sm flex-col items-center gap-3 px-6 text-center">
              <Text variant="caption">
                {isPreview ? t.face.avatar.previewUnavailable : contextLost ? t.face.avatar.contextLost : t.face.avatar.loadFailed}
              </Text>
              {reason && <code className="max-w-full break-words rounded-md bg-background/60 px-2 py-1 text-[11px] text-muted-foreground">{reason}</code>}
              {!isPreview && (
                <button
                  type="button"
                  onClick={() => setAttempt((a) => a + 1)}
                  className="cursor-pointer text-[12.5px] text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t.face.avatar.retry}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
