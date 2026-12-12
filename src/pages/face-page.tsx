import { useEffect, useState } from "react";
import { RefreshCw, Trash2, X } from "lucide-react";

import { api, convertFileSrc, toBackendError, type FaceClone, type FaceStatus } from "@/lib/api";
import { acknowledgeFace, clearFaceError, useCloneJobs } from "@/lib/clone-jobs";
import { formatDateTime } from "@/lib/format";
import { isPreview } from "@/lib/preview-flag";
import { t } from "@/i18n";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { useProfilePhoto } from "@/lib/profile-photo";
import type { FaceInstall } from "@/lib/use-face-install";
import { Page } from "@/components/layout/page";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { Steps } from "@/components/clone/steps";
import { FaceAvatar } from "@/components/face-avatar";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { CreatePanel } from "./face/create-panel";
import { FaceInstallCard } from "./face/install-card";

interface Props {
  profileId: string;
  status: FaceStatus | null;
  install: FaceInstall;
  clone: FaceClone | null;
  onCloneChange: (clone: FaceClone | null) => void;
  onBusyChange: (busy: boolean) => void;
  onOpenAccount: () => void;
}

export function FacePage({
  profileId,
  status,
  install,
  clone,
  onCloneChange,
  onBusyChange,
  onOpenAccount,
}: Props) {
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.face`);
  const [editing, setEditing] = useState(clone === null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { photo } = useProfilePhoto(profileId);
  const ready = status?.ready === true;
  const busy = deleting;
  const jobs = useCloneJobs();
  const finishedFaceAt = jobs.finishedFaceAt;
  const creating = jobs.face !== null;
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

  async function removeClone() {
    setConfirmDelete(false);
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
            { label: t.face.steps.photo, done: photo !== null },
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
              <FaceAvatar key={clone.createdAt} packagePath={clone.packagePath} version={clone.createdAt} className="aspect-[4/5] max-h-[640px] w-full" />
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
