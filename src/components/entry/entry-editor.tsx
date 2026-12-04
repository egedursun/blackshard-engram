import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

import { t } from "@/i18n";
import { BackendError, type Photo, type PhotoOwner } from "@/lib/api";
import { MIN_DURATION_MS, SAMPLE_RATE } from "@/lib/constants";
import type { EntryAdapter, EntryRecord } from "@/lib/entries";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { PhotosSection } from "@/components/photos-section";

import { AudioSection, type Phase } from "./audio-section";
import { readEntryDraft, writeEntryDraft } from "./drafts";
import { EntryConfirm, type ConfirmKind } from "./entry-confirm";
import { TextSection } from "./text-section";
import { useRecorder } from "./use-recorder";

interface EntryLabels {
  audioTitle: string;
  audioDescription: string;
  textPlaceholder: string;
  photosHint: string;
  deleteTitle: string;
  deleteHeading: string;
  removeAudioWithEntry: string;
}

interface Props<T extends EntryRecord> {
  entry: T | undefined;
  adapter: EntryAdapter<T>;
  draftKey: string;
  modelReady: boolean;
  onChange: (entry: T | null) => void;
  onBusyChange: (busy: boolean) => void;
  owner: PhotoOwner;
  photos: Photo[];
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
  labels: EntryLabels;
}

const DRAFT_DEBOUNCE_MS = 300;

function errorMessage(err: unknown): string {
  if (err instanceof BackendError || err instanceof Error) return err.message;
  return t.questions.entry.unknownError;
}

function textOf(entry: EntryRecord | null | undefined): string {
  return entry?.editedText ?? entry?.rawText ?? "";
}

export function EntryEditor<T extends EntryRecord>({
  entry,
  adapter,
  draftKey,
  modelReady,
  onChange,
  onBusyChange,
  owner,
  photos,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
  labels,
}: Props<T>) {
  const savedText = textOf(entry);
  const [restored] = useState(() => {
    const stored = readEntryDraft(draftKey);
    return stored !== null && stored !== savedText ? stored : null;
  });
  const [draft, setDraft] = useState(restored ?? savedText);
  const [lastSaved, setLastSaved] = useState(savedText);
  if (savedText !== lastSaved) {
    setLastSaved(savedText);
    if (draft === lastSaved) setDraft(savedText);
  }

  const [phase, setPhaseState] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const [pending, setPending] = useState<{ samples: Float32Array; durationMs: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingText, setSavingText] = useState(false);
  const savingRef = useRef(false);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [progress, setProgress] = useState({ percent: 0, startedAt: 0 });
  const [audioVersion, setAudioVersion] = useState(0);
  const recorder = useRecorder(() => void finishRecording());

  const hasEntry = entry !== undefined;
  const hasAudio = entry?.hasAudio ?? false;
  const hasText = entry?.rawText != null;
  const dirty = draft !== savedText;
  const draftFilled = draft.trim().length > 0;
  const unsavedDraft = dirty && draftFilled;
  const busy = phase !== "idle" || savingText;
  const textKeptOnRecord = hasText && !hasAudio;
  const draftSurvivesRecording = unsavedDraft && !hasAudio;
  const autoTranscribe = modelReady && !textKeptOnRecord && !draftSurvivesRecording;

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  const onBusyRef = useRef(onBusyChange);
  useEffect(() => {
    onBusyRef.current = onBusyChange;
  });
  useEffect(() => () => onBusyRef.current(false), []);

  const persisted = useRef<{ key: string; value: string | null } | null>(null);
  useEffect(() => {
    const value = unsavedDraft ? draft : null;
    persisted.current = { key: draftKey, value };
    const id = window.setTimeout(() => writeEntryDraft(draftKey, value), DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [draft, unsavedDraft, draftKey]);
  useEffect(
    () => () => {
      if (persisted.current) writeEntryDraft(persisted.current.key, persisted.current.value);
    },
    [],
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    adapter
      .onProgress((percent) => setProgress((prev) => ({ ...prev, percent })))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [adapter]);

  async function startRecording() {
    if (phaseRef.current !== "idle") return;
    setError(null);
    setPending(null);
    setPhase("starting");
    try {
      if (await recorder.start()) setPhase("recording");
      else setPhase("idle");
    } catch (err) {
      setPhase("idle");
      setError(errorMessage(err));
    }
  }

  async function finishRecording() {
    if (phaseRef.current !== "recording") return;
    setPhase("stopping");
    try {
      const samples = await recorder.stop();
      const durationMs = (samples.length * 1000) / SAMPLE_RATE;
      if (durationMs < MIN_DURATION_MS) {
        setPhase("idle");
        setError(t.questions.entry.tooShort);
        return;
      }
      setPending({ samples, durationMs });
      setPhase("review");
    } catch (err) {
      setPhase("idle");
      setError(errorMessage(err));
    }
  }

  async function cancelRecording() {
    if (phaseRef.current !== "recording") return;
    await recorder.cancel();
    setPhase("idle");
  }

  function discardPending() {
    if (phaseRef.current !== "review") return;
    setPending(null);
    setPhase("idle");
  }

  async function transcribe(force: boolean) {
    setError(null);
    setProgress({ percent: 0, startedAt: Date.now() });
    setPhase("transcribing");
    try {
      const dto = await adapter.transcribe(force);
      onChange(dto);
      setDraft(textOf(dto));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPhase("idle");
    }
  }

  async function commitRecording() {
    if (phaseRef.current !== "review" || !pending) return;
    const shouldTranscribe = autoTranscribe;
    setError(null);
    setPhase("saving");
    let saved: T;
    try {
      saved = await adapter.save(pending.samples);
    } catch (err) {
      setPhase("review");
      setError(t.questions.entry.saveFailed(errorMessage(err)));
      return;
    }
    onChange(saved);
    setPending(null);
    setAudioVersion((v) => v + 1);
    if (shouldTranscribe && saved.rawText == null) await transcribe(false);
    else setPhase("idle");
  }

  async function saveText() {
    if (!dirty || !draftFilled || savingRef.current || phaseRef.current !== "idle") return;
    const sent = draft;
    setError(null);
    savingRef.current = true;
    setSavingText(true);
    try {
      const dto = hasText ? await adapter.saveEdit(sent) : await adapter.saveText(sent.trim());
      onChange(dto);
      setDraft((current) => (current === sent ? textOf(dto) : current));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      savingRef.current = false;
      setSavingText(false);
    }
  }

  async function removeAudio() {
    if (phaseRef.current !== "idle") return;
    setError(null);
    setPhase("working");
    try {
      const result = await adapter.removeAudio();
      if (result === null) {
        photos.forEach((p) => onPhotoRemoved(p.id));
        onChange(null);
        setDraft("");
      } else {
        onChange(result);
      }
      setAudioVersion((v) => v + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPhase("idle");
    }
  }

  async function deleteEntry() {
    if (phaseRef.current !== "idle") return;
    setError(null);
    setPhase("working");
    try {
      await adapter.remove();
      photos.forEach((p) => onPhotoRemoved(p.id));
      onChange(null);
      setDraft("");
      setPending(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPhase("idle");
    }
  }

  function requestTranscribe() {
    if (phaseRef.current !== "idle") return;
    if (hasText || draftFilled) setConfirm("transcribe");
    else void transcribe(false);
  }

  function requestRecord() {
    if (hasAudio) setConfirm("rerecord");
    else void startRecording();
  }

  function runConfirmed(kind: ConfirmKind) {
    setConfirm(null);
    if (kind === "rerecord") void startRecording();
    else if (kind === "transcribe") void transcribe(true);
    else if (kind === "removeAudio") void removeAudio();
    else if (kind === "deleteEntry") void deleteEntry();
    else setDraft(savedText);
  }

  const reviewNote = textKeptOnRecord
    ? t.questions.entry.review.textKept
    : draftSurvivesRecording
      ? t.questions.entry.review.draftKept
      : !modelReady
        ? t.questions.entry.review.noModel
        : null;

  return (
    <>
      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}
      {restored !== null && unsavedDraft && <Alert tone="info">{t.questions.entry.text.draftRestored}</Alert>}

      <AudioSection
        title={labels.audioTitle}
        description={labels.audioDescription}
        phase={phase}
        busy={busy}
        entry={entry}
        adapter={adapter}
        audioVersion={audioVersion}
        modelReady={modelReady}
        elapsedMs={recorder.elapsedMs}
        wave={recorder.wave}
        pending={pending}
        autoTranscribe={autoTranscribe}
        reviewNote={reviewNote}
        progress={progress}
        onStart={() => void startRecording()}
        onStop={() => void finishRecording()}
        onCancel={() => void cancelRecording()}
        onDiscard={discardPending}
        onCommit={() => void commitRecording()}
        onRemoveAudio={() => setConfirm("removeAudio")}
        onRerecord={requestRecord}
        onTranscribe={requestTranscribe}
      />

      <TextSection
        entry={entry}
        draft={draft}
        placeholder={labels.textPlaceholder}
        busy={busy}
        locked={phase === "transcribing" || phase === "saving" || phase === "working"}
        saving={savingText}
        onDraftChange={setDraft}
        onSave={() => void saveText()}
        onDiscard={() => setConfirm("discardText")}
      />

      <PhotosSection
        owner={owner}
        emptyHint={labels.photosHint}
        photos={photos}
        hasOwner={hasEntry}
        onAdded={onPhotoAdded}
        onUpdated={onPhotoUpdated}
        onRemoved={onPhotoRemoved}
      />

      {hasEntry && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
          <div className="space-y-0.5">
            <Text variant="body" className="font-medium text-foreground">
              {labels.deleteHeading}
            </Text>
            <Text variant="small">{t.questions.entry.remove.body}</Text>
          </div>
          <Button variant="destructive" size="sm" onClick={() => setConfirm("deleteEntry")} disabled={busy}>
            <Trash2 /> {t.questions.entry.remove.action}
          </Button>
        </div>
      )}

      <EntryConfirm
        kind={confirm}
        context={{ hasText, modelReady, unsavedDraft, deleteTitle: labels.deleteTitle, removeAudioWithEntry: labels.removeAudioWithEntry }}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirmed}
      />
    </>
  );
}
