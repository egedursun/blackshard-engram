import { useEffect, useMemo, useState } from "react";
import { Loader2, Mic, MicOff, Shuffle, Square, Wand2 } from "lucide-react";

import { api, toBackendError, type VoiceClone } from "@/lib/api";
import { SAMPLE_RATE } from "@/lib/constants";
import { formatClock } from "@/lib/format";
import { t } from "@/i18n";
import { ConsentCheck } from "@/components/clone/consent-check";
import { PeakWave } from "@/components/peak-wave";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { PendingPlayer } from "./pending-player";
import { MAX_RECORD_MS, useReferenceRecorder } from "./use-reference-recorder";

const RECOMMENDED_MS = 10_000;
const WAVE_BARS = 120;

export function RecordPanel({
  onSaved,
  onBusyChange,
  onError,
}: {
  onSaved: (clone: VoiceClone) => void;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const scripts = t.voice.scripts;
  const [scriptIndex, setScriptIndex] = useState(0);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const recorder = useReferenceRecorder(onError);
  const { phase, pending } = recorder;
  const recordingBusy = phase === "starting" || phase === "recording" || saving;
  const script = scripts[scriptIndex % scripts.length];

  useEffect(() => {
    onBusyChange(recordingBusy);
  }, [recordingBusy, onBusyChange]);

  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const wave = useMemo(() => {
    const levels = recorder.levels;
    const scale = Math.max(0.2, levels.reduce((m, v) => Math.max(m, v), 0));
    const padded = new Array<number>(Math.max(0, WAVE_BARS - levels.length)).fill(0);
    return [...padded, ...levels.map((v) => Math.min(1, v / scale))];
  }, [recorder.levels]);

  async function save() {
    if (!pending || !consent || saving) return;
    onError(null);
    setSaving(true);
    try {
      onSaved(await api.saveVoiceCloneRecording(pending, script));
    } catch (err) {
      onError(toBackendError(err).message);
      setSaving(false);
    }
  }

  const pendingMs = pending ? (pending.length * 1000) / SAMPLE_RATE : 0;

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-xl bg-brand-violet/[0.06] px-5 py-4 ring-1 ring-inset ring-brand-violet/30">
        <div className="flex items-center justify-between gap-3">
          <Text variant="label">{t.voice.editor.readThis}</Text>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setScriptIndex((i) => (i + 1) % scripts.length);
              setConsent(false);
              recorder.discard();
            }}
            disabled={recordingBusy}
          >
            <Shuffle /> {t.voice.editor.anotherScript}
          </Button>
        </div>
        <p className="max-w-3xl text-[18px] leading-8 text-foreground">{script}</p>
      </div>

      {phase === "recording" ? (
        <div className="space-y-4">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="relative mr-1 flex size-2.5 self-center">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive/70" />
              <span className="relative inline-flex size-2.5 rounded-full bg-destructive" />
            </span>
            <span className="text-[28px] leading-none font-semibold">{formatClock(recorder.elapsedMs)}</span>
            <span className="text-[13px] text-muted-foreground">/ {formatClock(MAX_RECORD_MS)}</span>
          </div>
          <PeakWave peaks={wave} progress={1} label={t.voice.editor.liveWave} className="h-14" />
          {recorder.quiet && (
            <Text variant="caption" className="flex items-center gap-1.5 text-warning" role="status">
              <MicOff className="size-3.5" aria-hidden="true" /> {t.voice.editor.micQuiet}
            </Text>
          )}
          <div className="flex gap-2">
            <Button onClick={() => void recorder.finish()}>
              <Square className="fill-current" /> {t.voice.editor.stop}
            </Button>
            <Button variant="ghost" onClick={() => void recorder.cancel()}>
              {t.voice.editor.cancel}
            </Button>
          </div>
        </div>
      ) : phase === "review" && pending ? (
        <div className="space-y-4">
          <PendingPlayer samples={pending} />
          {pendingMs < RECOMMENDED_MS && <Alert tone="warning">{t.voice.editor.shortWarning(formatClock(pendingMs))}</Alert>}
          <div className="flex flex-col gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70 md:flex-row md:items-center md:justify-between">
            <ConsentCheck checked={consent} onChange={setConsent} disabled={saving}>
              {t.voice.consent}
            </ConsentCheck>
            <div className="flex shrink-0 gap-2">
              <Button variant="ghost" onClick={() => void recorder.start()} disabled={saving}>
                <Mic /> {t.voice.editor.rerecord}
              </Button>
              <Button onClick={() => void save()} disabled={!consent || saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Wand2 />} {t.voice.editor.saveAsSample}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => void recorder.start()}
            disabled={phase === "starting"}
            aria-label={t.voice.editor.start}
            className="grid size-14 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground shadow-[0_14px_32px_-12px_var(--brand-violet)] outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95 disabled:cursor-wait disabled:opacity-60 disabled:hover:scale-100"
          >
            {phase === "starting" ? <Loader2 className="size-6 animate-spin" /> : <Mic className="size-6" />}
          </button>
          <div className="space-y-0.5">
            <Text variant="body" className="font-medium text-foreground">
              {t.voice.editor.start}
            </Text>
            <Text variant="small">{t.voice.editor.startHint}</Text>
          </div>
        </div>
      )}
    </div>
  );
}
