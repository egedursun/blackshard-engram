import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Camera, ImageUp, Loader2, RefreshCw, Sun, Timer, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { assess, Checks, measure, type CheckItem, type Quality } from "@/components/face-photo-checks";
import { useFaceCamera } from "@/components/use-face-camera";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";

export interface CapturedPhoto {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  source: "camera" | "upload";
  quality: Quality;
}

type Source = "camera" | "upload" | "extra";

const MIN_SIDE = 512;
const MAX_BYTES = 40 * 1024 * 1024;
const ANALYSIS_MS = 400;
const SMOOTHING = 0.45;
const COUNTDOWN_SECONDS = 3;

function smooth(prev: Quality | null, next: Quality): Quality {
  if (!prev) return next;
  const mix = (a: number, b: number) => a + (b - a) * SMOOTHING;
  return { brightness: mix(prev.brightness, next.brightness), contrast: mix(prev.contrast, next.contrast), sharpness: mix(prev.sharpness, next.sharpness) };
}

function PhotoReview({ photo, disabled, reviewBody, onReset }: { photo: CapturedPhoto; disabled?: boolean; reviewBody?: string; onReset: () => void }) {
  const checks = assess(photo.quality);
  const bad = checks.some((c) => c.level === "bad");
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black/40 ring-1 ring-inset ring-border/70">
        <img src={photo.url} alt={t.face.capture.selectedAlt} className="size-full object-contain" />
      </div>
      <div className="flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <Text variant="body" className="font-medium text-foreground">
            {t.face.capture.reviewTitle}
          </Text>
          <Text variant="small">{reviewBody ?? t.face.capture.reviewBody}</Text>
          {checks.length > 0 && <Checks items={checks} />}
          {bad && (
            <Text variant="caption" className="text-warning">
              {t.face.capture.badWarning}
            </Text>
          )}
          <Text variant="caption" className="tabular-nums">
            {t.face.capture.meta(photo.width, photo.height, photo.source === "camera")}
          </Text>
        </div>
        <Button variant="outline" onClick={onReset} disabled={disabled} className="self-start">
          <RefreshCw /> {photo.source === "camera" ? t.face.capture.retake : t.face.capture.pickAnother}
        </Button>
      </div>
    </div>
  );
}

function FaceOval() {
  const id = useId();
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <mask id={`${id}-mask`}>
          <rect width="400" height="300" fill="white" />
          <ellipse cx="200" cy="138" rx="74" ry="98" fill="black" />
        </mask>
        <linearGradient id={`${id}-stroke`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand-violet)" />
          <stop offset="1" stopColor="var(--brand-cyan)" />
        </linearGradient>
      </defs>
      <rect width="400" height="300" fill="rgba(7,6,15,0.55)" mask={`url(#${id}-mask)`} />
      <ellipse cx="200" cy="138" rx="74" ry="98" fill="none" stroke={`url(#${id}-stroke)`} strokeWidth="2.5" strokeDasharray="6 6" />
      <line x1="150" y1="118" x2="250" y2="118" stroke="rgba(255,255,255,0.25)" strokeWidth="1" strokeDasharray="3 5" />
    </svg>
  );
}

function CameraCapture({ disabled, autoStart, onCapture }: { disabled?: boolean; autoStart: boolean; onCapture: (photo: CapturedPhoto) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const camera = useFaceCamera(videoRef);
  const [liveChecks, setLiveChecks] = useState<CheckItem[]>([]);
  const [countdown, setCountdown] = useState<number | null>(null);
  const live = camera.state === "live";
  const startOnMount = useRef(autoStart && !disabled);

  useEffect(() => {
    if (startOnMount.current) void camera.start();
  }, [camera.start]);

  useEffect(() => {
    if (!live) {
      setLiveChecks([]);
      setCountdown(null);
      return;
    }
    const canvas = document.createElement("canvas");
    let quality: Quality | null = null;
    let signature = "";
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (document.hidden || !v || !v.videoWidth) return;
      quality = smooth(quality, measure(v, v.videoWidth, v.videoHeight, canvas));
      const next = assess(quality);
      const nextSignature = next.map((c) => `${c.level}:${c.hint}`).join("|");
      if (nextSignature === signature) return;
      signature = nextSignature;
      setLiveChecks(next);
    }, ANALYSIS_MS);
    return () => window.clearInterval(id);
  }, [live]);

  const capture = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(v, 0, 0);
    const quality = measure(canvas, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        onCapture({ blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height, source: "camera", quality });
      },
      "image/jpeg",
      0.95,
    );
  }, [onCapture]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      capture();
      return;
    }
    const id = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [countdown, capture]);

  const canShoot = live && !disabled;

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black/50 ring-1 ring-inset ring-border/70">
        <video ref={videoRef} muted playsInline className={cn("size-full -scale-x-100 object-cover", !live && "opacity-0")} />
        {live && <FaceOval />}
        {live && (
          <p className="absolute inset-x-0 top-3 px-4 text-center text-[12.5px] font-medium text-white/90 drop-shadow">{t.face.capture.framingHint}</p>
        )}
        {countdown !== null && (
          <div className="absolute inset-0 grid place-items-center" aria-live="assertive">
            <span className="text-[88px] font-semibold text-white tabular-nums drop-shadow-[0_4px_24px_rgba(0,0,0,0.6)]">{countdown}</span>
          </div>
        )}
        {!live && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            {camera.state === "starting" ? (
              <Loader2 className="size-6 animate-spin text-brand-cyan" />
            ) : (
              <>
                <Camera className={cn("size-7", camera.error ? "text-destructive" : "text-muted-foreground")} />
                <Text variant="small" className={cn("max-w-sm", camera.error && "text-foreground/90")} role={camera.error ? "alert" : undefined}>
                  {camera.error ?? t.face.capture.cameraPrompt}
                </Text>
                <Button onClick={() => void camera.start(camera.deviceId)} disabled={disabled}>
                  <Camera /> {camera.error ? t.common.retry : t.face.capture.openCamera}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col justify-between gap-4">
        <div className="space-y-3">
          {camera.devices.length > 1 && (
            <div className="space-y-1.5">
              <Text variant="label">{t.face.capture.cameraSelect}</Text>
              <Select
                aria-label={t.face.capture.cameraSelect}
                value={camera.deviceId ?? ""}
                disabled={disabled || camera.state === "starting" || countdown !== null}
                onChange={(e) => void camera.start(e.target.value)}
              >
                {camera.devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || t.face.capture.cameraFallback(i + 1)}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <Text variant="label">{t.face.capture.liveCheck}</Text>
          {liveChecks.length > 0 ? <Checks items={liveChecks} /> : <Text variant="small">{t.face.capture.liveCheckIdle}</Text>}
          <div className="flex items-start gap-2 rounded-xl bg-background/40 px-3 py-2.5 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-border/70">
            <Sun className="mt-0.5 size-4 shrink-0 text-warning" />
            {t.face.capture.windowTip}
          </div>
        </div>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={capture} disabled={!canShoot || countdown !== null} className="w-full">
              <Camera /> {t.face.capture.now}
            </Button>
            {countdown !== null ? (
              <Button variant="secondary" onClick={() => setCountdown(null)} className="w-full">
                <X /> {t.face.capture.cancelTimer}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setCountdown(COUNTDOWN_SECONDS)} disabled={!canShoot} className="w-full">
                <Timer /> {t.face.capture.timerShort}
              </Button>
            )}
          </div>
          {!live && !disabled && <Text variant="caption">{t.face.capture.shootNeedsCamera}</Text>}
        </div>
      </div>
    </div>
  );
}

function UploadDrop({ disabled, onPick }: { disabled?: boolean; onPick: (photo: CapturedPhoto) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const token = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      token.current++;
    },
    [],
  );

  async function pickFile(file: File | undefined) {
    if (!file || disabled) return;
    const mine = ++token.current;
    setError(null);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError(t.face.capture.wrongType);
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(t.face.capture.tooLarge);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    setChecking(true);
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      if (mine === token.current) {
        setChecking(false);
        setError(t.face.capture.openFailed);
      }
      return;
    }
    if (mine !== token.current) {
      URL.revokeObjectURL(url);
      return;
    }
    setChecking(false);
    if (Math.min(img.naturalWidth, img.naturalHeight) < MIN_SIDE) {
      URL.revokeObjectURL(url);
      setError(t.face.capture.tooSmall(img.naturalWidth, img.naturalHeight));
      return;
    }
    onPick({ blob: file, url, width: img.naturalWidth, height: img.naturalHeight, source: "upload", quality: measure(img, img.naturalWidth, img.naturalHeight) });
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void pickFile(e.dataTransfer.files[0]);
      }}
      className={cn(
        "flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-12 text-center transition-colors",
        dragging ? "border-brand-violet bg-brand-violet/[0.06]" : "border-border/80",
        disabled && "opacity-60",
      )}
    >
      {checking ? <Loader2 className="size-7 animate-spin text-brand-cyan" /> : <ImageUp className="size-7 text-muted-foreground" />}
      <Text variant="body" className="font-medium text-foreground">
        {t.face.capture.dropTitle}
      </Text>
      <Text variant="small">{t.face.capture.dropHint}</Text>
      <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={disabled || checking}>
        <ImageUp /> {t.face.capture.chooseFile}
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          void pickFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && (
        <Text variant="caption" className="text-destructive" role="alert">
          {error}
        </Text>
      )}
    </div>
  );
}

export function FacePhotoCapture({
  photo,
  onPhoto,
  disabled,
  reviewBody,
  extra,
}: {
  photo: CapturedPhoto | null;
  onPhoto: (photo: CapturedPhoto | null) => void;
  disabled?: boolean;
  reviewBody?: string;
  extra?: { label: string; content: ReactNode };
}) {
  const [mode, setMode] = useState<Source>("camera");
  const [resumeCamera, setResumeCamera] = useState(false);

  if (photo)
    return (
      <PhotoReview
        photo={photo}
        disabled={disabled}
        reviewBody={reviewBody}
        onReset={() => {
          setResumeCamera(photo.source === "camera");
          onPhoto(null);
        }}
      />
    );

  return (
    <div className="space-y-4">
      <Segmented<Source>
        label={t.face.capture.sourceLabel}
        value={mode}
        onChange={setMode}
        disabled={disabled}
        options={[
          { value: "camera", label: t.face.capture.camera },
          { value: "upload", label: t.face.capture.upload },
          ...(extra ? [{ value: "extra" as const, label: extra.label }] : []),
        ]}
      />
      {mode === "camera" ? (
        <CameraCapture disabled={disabled} autoStart={resumeCamera} onCapture={onPhoto} />
      ) : mode === "upload" || !extra ? (
        <UploadDrop disabled={disabled} onPick={onPhoto} />
      ) : (
        extra.content
      )}
    </div>
  );
}
