import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2, Play, RotateCcw, ScanFace } from "lucide-react";

import { api, fileUrl, toBackendError, type ProfilePhoto, type TalkSample } from "@/lib/api";
import { cropStyle, profilePhotoUrl } from "@/lib/profile-photo";
import { formatTotalDuration } from "@/lib/format";
import { useTalkStatus } from "@/lib/use-talk-status";
import { t } from "@/i18n";
import { LightboxShell } from "@/components/lightbox-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { Text } from "@/components/ui/typography";

const SAMPLE_MS = 7000;
const FRAME_MS = 40;
const STAGE = "max-h-[min(60vh,calc(100vh-22rem))] max-w-[min(88vw,1100px)]";

type Phase = "idle" | "running" | "ready" | "failed";

export interface TalkSampleState {
  phase: Phase;
  sample: TalkSample | null;
  error: string | null;
  startedAt: number | null;
  start: () => void;
}

interface SampleState {
  key: string | null;
  phase: Phase;
  sample: TalkSample | null;
  error: string | null;
  startedAt: number | null;
}

function photoKey(photo: ProfilePhoto | null): string | null {
  return photo ? `${photo.updatedAt}:${photo.crop.x}:${photo.crop.y}:${photo.crop.width}:${photo.crop.height}` : null;
}

export function useTalkSample(photo: ProfilePhoto | null, active: boolean): TalkSampleState {
  const key = photoKey(photo);
  const [state, setState] = useState<SampleState>({ key, phase: "idle", sample: null, error: null, startedAt: null });
  const keyRef = useRef(key);
  keyRef.current = key;
  const checked = useRef<string | null>(null);
  const current = state.key === key ? state : { key, phase: "idle" as Phase, sample: null, error: null, startedAt: null };

  useEffect(() => {
    if (!active || !key || checked.current === key) return;
    checked.current = key;
    setState((s) => (s.key === key ? s : { key, phase: "idle", sample: null, error: null, startedAt: null }));
    api
      .talkSampleCached()
      .then((sample) => setState((s) => (s.key === key && s.phase === "idle" && sample ? { ...s, phase: "ready", sample } : s)))
      .catch(() => undefined);
  }, [active, key]);

  const start = useCallback(() => {
    const at = keyRef.current;
    if (!at) return;
    setState({ key: at, phase: "running", sample: null, error: null, startedAt: Date.now() });
    api.talkSample().then(
      (sample) => setState((s) => (s.key === at ? { ...s, phase: "ready", sample, startedAt: null } : s)),
      (err) => setState((s) => (s.key === at ? { ...s, phase: "failed", error: toBackendError(err).message, startedAt: null } : s)),
    );
  }, []);

  return { phase: current.phase, sample: current.sample, error: current.error, startedAt: current.startedAt, start };
}

function useElapsed(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, now - since);
}

function TalkPanel({
  faceReady,
  talk,
  estimateMs,
  onOpenFace,
  onReplay,
}: {
  faceReady: boolean | null;
  talk: TalkSampleState;
  estimateMs: number | null;
  onOpenFace?: () => void;
  onReplay: () => void;
}) {
  const copy = t.account.photo.viewer.talk;
  const elapsed = useElapsed(talk.phase === "running" ? talk.startedAt : null);
  const running = talk.phase === "running";
  const progress = estimateMs ? Math.min(95, (elapsed / estimateMs) * 100) : 90 * (1 - Math.exp(-elapsed / 30000));

  const action =
    talk.phase === "ready" ? (
      <Button variant="outline" size="sm" onClick={onReplay}>
        <RotateCcw /> {copy.replay}
      </Button>
    ) : (
      <Button size="sm" onClick={talk.start} disabled={faceReady !== true || running}>
        {running || faceReady === null ? <Loader2 className="animate-spin" /> : talk.phase === "failed" ? <RotateCcw /> : <Play />}
        {running ? copy.running : faceReady === null ? copy.checking : talk.phase === "failed" ? copy.retry : copy.start}
      </Button>
    );

  return (
    <div className="w-[min(88vw,620px)] space-y-4 rounded-xl bg-card/80 p-4 text-left ring-1 ring-inset ring-border/70">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-violet ring-1 ring-inset ring-brand-violet/25">
          <ScanFace className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1 basis-60 space-y-1">
          <Text variant="label">{copy.title}</Text>
          <Text variant="caption">{talk.phase === "ready" && talk.sample ? copy.ready(formatTotalDuration(talk.sample.generationMs)) : copy.body}</Text>
        </div>
        <div className="shrink-0">{action}</div>
      </div>

      {running && (
        <div className="space-y-2">
          <Progress value={progress} aria-label={copy.running} />
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <Text variant="caption">{estimateMs ? copy.estimate(formatTotalDuration(estimateMs)) : copy.warming}</Text>
            <Text variant="caption" className="font-mono tabular-nums">
              {copy.elapsed(formatTotalDuration(elapsed))}
            </Text>
          </div>
        </div>
      )}

      {faceReady === false && (
        <Alert tone="warning" title={copy.missingTitle}>
          <p>{copy.missingBody}</p>
          {onOpenFace && (
            <Button variant="outline" size="sm" className="mt-3" onClick={onOpenFace}>
              {copy.openFace} <ArrowRight />
            </Button>
          )}
        </Alert>
      )}

      {talk.phase === "failed" && talk.error && (
        <Alert tone="destructive" title={copy.failed}>
          <span className="whitespace-pre-line">{talk.error}</span>
        </Alert>
      )}
    </div>
  );
}

export function ProfilePhotoViewer({
  photo,
  faceReady,
  talk,
  onOpenFace,
  onClose,
}: {
  photo: ProfilePhoto;
  faceReady: boolean | null;
  talk: TalkSampleState;
  onOpenFace?: () => void;
  onClose: () => void;
}) {
  const copy = t.account.photo.viewer;
  const status = useTalkStatus(faceReady === true);
  const [view, setView] = useState<"photo" | "video">("photo");
  const [replays, setReplays] = useState(0);
  const finished = useRef(talk.phase);
  const estimateMs = status?.msPerFrame ? (SAMPLE_MS / FRAME_MS) * status.msPerFrame : null;
  useEffect(() => {
    if (finished.current === "running" && talk.phase === "ready") setView("video");
    if (talk.phase !== "ready") setView("photo");
    finished.current = talk.phase;
  }, [talk.phase]);

  const video = talk.phase === "ready" && talk.sample ? talk.sample : null;
  const showVideo = view === "video" && video !== null;

  return (
    <LightboxShell
      label={copy.label}
      onClose={onClose}
      leading={<Text variant="caption">{copy.label}</Text>}
    >
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-6 pb-8 scrollbar-thin">
        {video && (
          <Segmented
            label={copy.view}
            value={view}
            onChange={setView}
            options={[
              { value: "photo", label: copy.photo },
              { value: "video", label: copy.video },
            ]}
          />
        )}
        <div className={`${STAGE} shrink-0 overflow-hidden rounded-xl ring-1 ring-inset ring-border/70 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]`}>
          {showVideo ? (
            <div style={cropStyle(profilePhotoUrl(photo), photo.crop)}>
              <video
                key={`${video.path}:${replays}`}
                src={fileUrl(video.path)}
                muted
                autoPlay
                playsInline
                aria-label={copy.video}
                className="block aspect-square h-[min(60vh,calc(100vh-22rem))] max-w-[min(88vw,1100px)] object-cover"
              />
            </div>
          ) : (
            <img src={profilePhotoUrl(photo)} alt={copy.label} draggable={false} className={`block w-auto ${STAGE} object-contain`} />
          )}
        </div>
        <TalkPanel
          faceReady={faceReady}
          talk={talk}
          estimateMs={estimateMs}
          onOpenFace={onOpenFace}
          onReplay={() => {
            setView("video");
            setReplays((n) => n + 1);
          }}
        />
      </div>
    </LightboxShell>
  );
}
