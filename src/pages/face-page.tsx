import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { RefreshCw, Trash2, X } from "lucide-react";

import { api, convertFileSrc, toBackendError, type FaceClone, type FaceStatus, type VoiceClone, type VoiceSample } from "@/lib/api";
import { acknowledgeFace, clearFaceError, useCloneJobs } from "@/lib/clone-jobs";
import { prefs } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { isPreview } from "@/lib/preview-flag";
import { t } from "@/i18n";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import type { FaceInstall } from "@/lib/use-face-install";
import { Page } from "@/components/layout/page";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { useExclusivePlayback } from "@/components/clone/exclusive-audio";
import { Steps } from "@/components/clone/steps";
import { FaceAvatar, type AvatarDriver } from "@/components/face-avatar";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { CreatePanel } from "./face/create-panel";
import { FaceInstallCard } from "./face/install-card";
import { SpeakPanel } from "./face/speak-panel";

interface Props {
  profileId: string;
  status: FaceStatus | null;
  install: FaceInstall;
  clone: FaceClone | null;
  voiceClone: VoiceClone | null;
  voiceSamples: VoiceSample[];
  onCloneChange: (clone: FaceClone | null) => void;
  onVoiceSamplesChange: Dispatch<SetStateAction<VoiceSample[]>>;
  onBusyChange: (busy: boolean) => void;
  onOpenVoice: () => void;
  onOpenAccount: () => void;
}

export function FacePage({
  profileId,
  status,
  install,
  clone,
  voiceClone,
  voiceSamples,
  onCloneChange,
  onVoiceSamplesChange,
  onBusyChange,
  onOpenVoice,
  onOpenAccount,
}: Props) {
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.face`);
  useExclusivePlayback();
  const [editing, setEditing] = useState(clone === null);
  const [speakBusy, setSpeakBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const driver = useRef<AvatarDriver>({ track: null, audio: null });

  const ready = status?.ready === true;
  const busy = speakBusy || deleting;
  const jobs = useCloneJobs();
  const finishedFaceAt = jobs.finishedFaceAt;
  const creating = jobs.face !== null;
  const spokenKey = `blackshard.face.spoken.${profileId}`;
  const [spokenFor, setSpokenFor] = useState(() => prefs.get(spokenKey));
  const spoken = clone !== null && spokenFor === String(clone.createdAt);
  const markSpoken = useCallback(() => {
    if (!clone) return;
    const value = String(clone.createdAt);
    prefs.set(spokenKey, value);
    setSpokenFor(value);
  }, [clone, spokenKey]);
  const showClone = clone !== null && !editing && !creating && !jobs.faceError;

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  useEffect(() => {
    if (clone === null) setEditing(true);
  }, [clone]);

  useEffect(() => {
    if (finishedFaceAt === null) return;
    setEditing(false);
    acknowledgeFace();
  }, [finishedFaceAt]);

  const addSample = useCallback(
    (sample: VoiceSample) => onVoiceSamplesChange((prev) => [sample, ...prev.filter((s) => s.id !== sample.id)]),
    [onVoiceSamplesChange],
  );

  async function removeClone() {
    setConfirmDelete(false);
    driver.current.audio?.pause();
    setError(null);
    setDeleting(true);
    try {
      await api.deleteFaceClone();
      onCloneChange(null);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setDeleting(false);
    }
  }

  const previewUrl = clone?.previewPath && !isPreview ? `${convertFileSrc(clone.previewPath)}?v=${clone.createdAt}` : null;

  return (
    <>
      <Page scrollRef={scrollRef} title={t.face.title} description={t.face.description}>
        <Steps
          label={t.face.steps.label}
          items={[
            { label: t.face.steps.install, done: ready },
            { label: t.face.steps.create, done: clone !== null },
            { label: t.face.steps.speak, done: spoken },
          ]}
        />

        {status && !ready && <FaceInstallCard status={status} install={install} />}
        {error && (
          <Alert tone="destructive" onDismiss={() => setError(null)}>
            <span className="whitespace-pre-line">{error}</span>
          </Alert>
        )}

        <Section
          title={t.face.section.title}
          description={t.face.section.description}
          actions={
            showClone ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} className="hover:text-destructive" disabled={busy}>
                  <Trash2 /> {t.common.delete}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)} disabled={busy || !ready}>
                  <RefreshCw /> {t.face.section.recreate}
                </Button>
              </>
            ) : clone && !creating ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError(null);
                  clearFaceError();
                  setEditing(false);
                }}
                disabled={busy}
              >
                <X /> {t.face.section.cancel}
              </Button>
            ) : undefined
          }
        >
          {showClone ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <FaceAvatar key={clone.createdAt} packagePath={clone.packagePath} version={clone.createdAt} driver={driver} className="aspect-[4/5] max-h-[640px] w-full" />
              <div className="min-w-0 space-y-4">
                {previewUrl && (
                  <div className="space-y-2">
                    <Text variant="label">{t.face.section.usedPhoto}</Text>
                    <img src={previewUrl} alt={t.face.section.usedPhotoAlt} className="aspect-square w-40 rounded-xl object-cover ring-1 ring-inset ring-border/70" />
                  </div>
                )}
                <Text variant="caption">
                  {clone.sourceKind === "camera" ? t.face.section.fromCamera : clone.sourceKind === "profile" ? t.face.section.fromProfile : t.face.section.fromUpload} · {formatDateTime(clone.createdAt)} ·{" "}
                  {t.face.section.createdIn(Math.round(clone.generationMs / 1000))}
                </Text>
                <Text variant="small">{t.face.section.viewHint}</Text>
              </div>
            </div>
          ) : (
            <CreatePanel ready={ready} profileId={profileId} onOpenAccount={onOpenAccount} />
          )}
        </Section>

        {showClone && (
          <Section title={t.face.speak.title} description={t.face.speak.description}>
            {!voiceClone ? (
              <div className="flex flex-col items-start gap-3 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70">
                <Text variant="small">{t.face.speak.needVoice}</Text>
                <Button variant="outline" size="sm" onClick={onOpenVoice}>
                  {t.face.speak.openVoice}
                </Button>
              </div>
            ) : (
              <SpeakPanel driver={driver} samples={voiceSamples} onSample={addSample} onBusyChange={setSpeakBusy} onSpoke={markSpoken} />
            )}
          </Section>
        )}
      </Page>

      <ConfirmDeleteDialog
        open={confirmDelete}
        title={t.face.confirm.title}
        body={t.face.confirm.body}
        cancelLabel={t.face.confirm.cancel}
        confirmLabel={t.face.confirm.delete}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void removeClone()}
      />
    </>
  );
}
