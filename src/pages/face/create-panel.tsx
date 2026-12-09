import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import type { FaceJobProgress } from "@/lib/api";
import { cancelFaceCreation, clearFaceError, startFaceCreation, useCloneJobs } from "@/lib/clone-jobs";
import { formatClock, formatPercent } from "@/lib/format";
import { t } from "@/i18n";
import { errorMessage } from "@/components/clone/errors";
import { FaceGuide } from "@/components/face-photo-checks";
import { FacePhotoCapture, type CapturedPhoto } from "@/components/face-photo-capture";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { Text } from "@/components/ui/typography";
import { CreateRow } from "./create-row";
import { ProfileSource } from "./profile-source";

function stageLabel(stage: string): string {
  return (t.face.stages as Record<string, string>)[stage] ?? t.face.stageFallback;
}

function CreationProgress({ job, startedAt, cancelling, cancelError, onCancel }: { job: FaceJobProgress | null; startedAt: number; cancelling: boolean; cancelError: string | null; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const percent = Math.round((job?.progress ?? 0) * 100);
  return (
    <div className="space-y-4 rounded-2xl bg-background/40 p-6 ring-1 ring-inset ring-border/70" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Text variant="body" className="flex min-w-0 items-center gap-2 font-medium text-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin text-brand-cyan" /> {job ? stageLabel(job.stage) : t.face.stages.start}
        </Text>
        <div className="ml-auto flex items-center gap-3">
          <span className="font-mono text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
            {formatPercent(percent)} · {formatClock(Math.max(0, now - startedAt))}
          </span>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={cancelling}>
            {cancelling && <Loader2 className="animate-spin" />}
            {t.face.section.cancelJob}
          </Button>
        </div>
      </div>
      <InlineError message={cancelError} className="justify-end text-right" />
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
        <div className="h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-500" style={{ width: `${Math.max(3, percent)}%` }} />
      </div>
      <Text variant="caption">{t.face.section.firstRunHint}</Text>
    </div>
  );
}

export function CreatePanel({ ready, profileId, onOpenAccount }: { ready: boolean; profileId: string; onOpenAccount: () => void }) {
  const jobs = useCloneJobs();
  const job = jobs.face;
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [preparing, setPreparing] = useState(false);
  const error = jobs.faceError ? errorMessage(jobs.faceError) : null;

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  const choose = useCallback((next: CapturedPhoto | null) => setPhoto(next), []);

  async function create() {
    if (!photo || job || preparing) return;
    setPreparing(true);
    try {
      const bytes = new Uint8Array(await photo.blob.arrayBuffer());
      void startFaceCreation(bytes, photo.source);
    } finally {
      setPreparing(false);
    }
  }

  function createFromProfile() {
    if (job || preparing) return;
    void startFaceCreation(new Uint8Array(), "profile");
  }

  if (job) return <CreationProgress job={job.progress} startedAt={job.startedAt} cancelling={job.cancelling} cancelError={job.cancelError} onCancel={cancelFaceCreation} />;

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-2xl bg-brand-violet/[0.05] p-5 ring-1 ring-inset ring-brand-violet/25">
        <Text variant="label">{t.face.section.guideTitle}</Text>
        <FaceGuide />
      </div>
      <FacePhotoCapture
        photo={photo}
        onPhoto={choose}
        disabled={!ready}
        extra={{
          label: t.face.capture.profile,
          content: <ProfileSource profileId={profileId} ready={ready} onCreate={createFromProfile} onOpenAccount={onOpenAccount} />,
        }}
      />
      {photo && <CreateRow key={photo.url} disabled={!ready || preparing} onCreate={() => void create()} />}
      {error && (
        <Alert tone="destructive" onDismiss={clearFaceError}>
          <span className="whitespace-pre-line">{error}</span>
        </Alert>
      )}
      {!ready && <Text variant="caption">{t.face.section.installFirst}</Text>}
    </div>
  );
}
