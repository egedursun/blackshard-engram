import { useEffect, useState, type MutableRefObject } from "react";
import { Loader2, Play, Square, Wand2 } from "lucide-react";

import type { VoiceSample } from "@/lib/api";
import { formatInteger, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { language, t } from "@/i18n";
import type { AvatarDriver } from "@/components/face-avatar";
import { VoiceSampleList } from "@/components/voice-sample-list";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { Textarea } from "@/components/ui/textarea";
import { MAX_TEXT_CHARS } from "../voice/synthesis-panel";
import { useFaceSpeech } from "./use-face-speech";
import { InlineError } from "@/components/ui/inline-error";

export function SpeakPanel({
  driver,
  samples,
  onSample,
  onBusyChange,
  onSpoke,
}: {
  driver: MutableRefObject<AvatarDriver>;
  samples: VoiceSample[];
  onSample: (sample: VoiceSample) => void;
  onBusyChange: (busy: boolean) => void;
  onSpoke: () => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { speech, playingId, job, cancelling, cancelError, toggle, speak, cancel } = useFaceSpeech({ driver, onSample, onError: setError, onSpoke });
  const busy = speech !== null && speech.phase !== "play";
  const trimmed = text.trim();

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  function submit() {
    if (!trimmed || busy) return;
    void speak(trimmed);
  }

  const status =
    speech?.phase === "voice"
      ? t.face.speak.generatingVoice
      : speech?.phase === "face"
        ? job
          ? t.face.speak.extractingPercent(formatPercent(job.progress * 100))
          : t.face.speak.extracting
        : t.face.speak.chars(formatInteger(text.length), formatInteger(MAX_TEXT_CHARS));

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT_CHARS))}
          maxLength={MAX_TEXT_CHARS}
          placeholder={t.face.speak.placeholder}
          aria-label={t.face.speak.title}
          disabled={busy}
          lang={language()}
          className="min-h-32 rounded-xl bg-input px-4 py-3 text-[15px] leading-7"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Text variant="caption" className={cn("min-w-0 tabular-nums", !busy && text.length >= MAX_TEXT_CHARS && "text-warning")} aria-live="polite">
            {status}
          </Text>
          <div className="ml-auto flex items-center gap-2">
            {busy && (
              <Button variant="ghost" onClick={cancel} disabled={cancelling}>
                {t.face.speak.cancel}
              </Button>
            )}
            <Button onClick={submit} disabled={!trimmed || busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} {t.face.speak.submit}
            </Button>
          </div>
        </div>
        <InlineError message={cancelError} className="justify-end text-right" />
        {error && (
          <Alert tone="destructive" onDismiss={() => setError(null)}>
            <span className="whitespace-pre-line">{error}</span>
          </Alert>
        )}
      </div>
      <div className="min-w-0 space-y-2">
        <Text variant="label">{t.face.speak.clipsLabel}</Text>
        <VoiceSampleList
          samples={samples}
          pageSize={8}
          height="h-[22rem]"
          emptyText={t.face.speak.clipsEmpty}
          highlightId={playingId ?? speech?.sampleId ?? null}
          leading={(s) => {
            const playing = playingId === s.id;
            const loading = speech?.phase === "face" && speech.sampleId === s.id;
            const label = loading ? t.face.speak.cancel : playing ? t.face.speak.stop : t.face.speak.playOnFace;
            return (
              <button
                type="button"
                onClick={() => (loading ? cancel() : toggle(s))}
                disabled={(busy && !loading) || (loading && cancelling)}
                aria-label={label}
                title={label}
                className={cn(
                  "grid size-8 shrink-0 cursor-pointer place-items-center rounded-full ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
                  playing ? "bg-brand-violet text-white ring-brand-violet" : "bg-background/60 ring-border hover:bg-accent",
                )}
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : playing ? <Square className="size-3 fill-current" /> : <Play className="ml-0.5 size-3.5 fill-current" />}
              </button>
            );
          }}
        />
        <Text variant="caption">{t.face.speak.firstPlayHint}</Text>
      </div>
    </div>
  );
}
