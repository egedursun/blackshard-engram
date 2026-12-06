import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { RefreshCw, Trash2, X } from "lucide-react";

import { api, toBackendError, type AnswerDto, type MemoryDto, type VoiceClone, type VoiceModelStatus, type VoiceSample } from "@/lib/api";
import { acknowledgeSample, useCloneJobs } from "@/lib/clone-jobs";
import { t } from "@/i18n";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import type { VoiceModelDownload } from "@/lib/use-voice-model";
import { Page } from "@/components/layout/page";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { useExclusivePlayback } from "@/components/clone/exclusive-audio";
import { Steps } from "@/components/clone/steps";
import { buildCandidates } from "@/components/voice-reference-picker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { ClipList } from "./voice/clip-list";
import { ModelCard } from "./voice/model-card";
import { ReferenceEditor } from "./voice/reference-editor";
import { ReferenceSummary } from "./voice/reference-summary";
import { SynthesisPanel } from "./voice/synthesis-panel";

type Confirm = null | { kind: "clone" } | { kind: "sample"; sample: VoiceSample };

interface Props {
  profileId: string;
  answers: Record<string, AnswerDto>;
  memories: MemoryDto[];
  sttReady: boolean;
  modelStatus: VoiceModelStatus | null;
  modelDownload: VoiceModelDownload;
  clone: VoiceClone | null;
  samples: VoiceSample[];
  onCloneChange: (clone: VoiceClone | null) => void;
  onSamplesChange: Dispatch<SetStateAction<VoiceSample[]>>;
  onBusyChange: (busy: boolean) => void;
}

export function VoicePage({
  profileId,
  answers,
  memories,
  sttReady,
  modelStatus,
  modelDownload,
  clone,
  samples,
  onCloneChange,
  onSamplesChange,
  onBusyChange,
}: Props) {
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.voice`);
  useExclusivePlayback();
  const candidates = useMemo(() => buildCandidates(answers, memories), [answers, memories]);
  const [editing, setEditing] = useState(clone === null);
  const [editorBusy, setEditorBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const shownConfirm = useRef<Confirm>(null);
  if (confirm) shownConfirm.current = confirm;
  const confirmClone = shownConfirm.current?.kind === "clone";
  const [freshId, setFreshId] = useState<string | null>(null);
  const [openSampleId, setOpenSampleId] = useState<string | null>(null);

  const ready = modelStatus?.ready === true;
  const runtimeMissing = modelStatus !== null && !modelStatus.runtimeAvailable;
  const canSynthesize = ready && clone !== null && !runtimeMissing;
  const busy = editorBusy || deleting;
  const finishedSampleId = useCloneJobs().finishedSampleId;

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  useEffect(() => {
    if (clone === null) setEditing(true);
  }, [clone]);

  const finishClone = useCallback(
    (saved: VoiceClone) => {
      onCloneChange(saved);
      onSamplesChange([]);
      setOpenSampleId(null);
      setFreshId(null);
      setEditing(false);
    },
    [onCloneChange, onSamplesChange],
  );

  useEffect(() => {
    if (!finishedSampleId) return;
    setFreshId(finishedSampleId);
    setOpenSampleId(finishedSampleId);
    acknowledgeSample();
  }, [finishedSampleId]);

  async function runConfirm() {
    const target = confirm;
    setConfirm(null);
    if (!target) return;
    setError(null);
    setDeleting(true);
    try {
      if (target.kind === "clone") {
        await api.deleteVoiceClone();
        onCloneChange(null);
        onSamplesChange([]);
      } else {
        await api.deleteVoiceSample(target.sample.id);
        onSamplesChange((prev) => prev.filter((s) => s.id !== target.sample.id));
        setOpenSampleId((id) => (id === target.sample.id ? null : id));
      }
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Page scrollRef={scrollRef} title={t.voice.title} description={t.voice.description}>
        <Steps
          label={t.voice.steps.label}
          items={[
            { label: t.voice.steps.download, done: ready },
            { label: t.voice.steps.sample, done: clone !== null },
            { label: t.voice.steps.speak, done: clone !== null && samples.length > 0 },
          ]}
        />

        {runtimeMissing && (
          <Alert tone="destructive" title={t.voice.model.runtimeMissingTitle}>
            {t.voice.model.runtimeMissing}
          </Alert>
        )}
        {modelStatus && !ready && <ModelCard status={modelStatus} download={modelDownload} />}
        {error && (
          <Alert tone="destructive" onDismiss={() => setError(null)}>
            <span className="whitespace-pre-line">{error}</span>
          </Alert>
        )}

        <Section
          title={t.voice.sampleSection.title}
          description={t.voice.sampleSection.description}
          actions={
            clone && !editing ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: "clone" })} className="hover:text-destructive" disabled={busy}>
                  <Trash2 /> {t.common.delete}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)} disabled={busy}>
                  <RefreshCw /> {t.voice.sampleSection.replace}
                </Button>
              </>
            ) : clone && editing ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError(null);
                  setEditing(false);
                }}
                disabled={busy}
              >
                <X /> {t.voice.sampleSection.cancel}
              </Button>
            ) : undefined
          }
        >
          {clone && !editing ? (
            <ReferenceSummary clone={clone} memories={memories} />
          ) : (
            <ReferenceEditor candidates={candidates} sttReady={sttReady} onSaved={finishClone} onBusyChange={setEditorBusy} />
          )}
        </Section>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Section title={t.voice.tryIt.title} description={t.voice.tryIt.description}>
            <SynthesisPanel canSynthesize={canSynthesize} modelReady={ready} />
          </Section>

          <Section title={t.voice.clips.title} description={t.voice.clips.description}>
            <ClipList
              samples={samples}
              emptyText={canSynthesize ? t.voice.clips.empty : t.voice.clips.emptyNotReady}
              openId={openSampleId}
              onOpenChange={setOpenSampleId}
              highlightId={freshId}
              onDelete={(sample) => setConfirm({ kind: "sample", sample })}
            />
          </Section>
        </div>
      </Page>

      <ConfirmDeleteDialog
        open={confirm !== null}
        title={confirmClone ? t.voice.confirm.cloneTitle : t.voice.confirm.clipTitle}
        body={confirmClone ? t.voice.confirm.cloneBody : t.voice.confirm.clipBody}
        cancelLabel={t.voice.confirm.cancel}
        confirmLabel={t.voice.confirm.delete}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runConfirm()}
      />
    </>
  );
}
