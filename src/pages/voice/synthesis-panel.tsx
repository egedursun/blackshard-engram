import { useState } from "react";
import { Wand2 } from "lucide-react";

import { cancelSynthesis, clearSynthesisError, setSynthesisDraft, startSynthesis, useCloneJobs } from "@/lib/clone-jobs";
import { formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { language, t } from "@/i18n";
import { errorMessage } from "@/components/clone/errors";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { Textarea } from "@/components/ui/textarea";
import { LiveSegmentsPlayer } from "./live-segments-player";
import { CHUNK_CHARS, chunkCount, estimateSeconds, formatEta, SynthesisProgress } from "./synthesis-progress";

export const MAX_TEXT_CHARS = 5_000;

export function SynthesisPanel({ canSynthesize, modelReady }: { canSynthesize: boolean; modelReady: boolean }) {
  const jobs = useCloneJobs();
  const job = jobs.synthesis;
  const text = job ? job.text : jobs.synthesisDraft;
  const [truncated, setTruncated] = useState(false);
  const synthesizing = job !== null;
  const trimmed = text.trim();
  const error = jobs.synthesisError ? errorMessage(jobs.synthesisError) : null;

  function updateText(value: string) {
    setTruncated(value.length > MAX_TEXT_CHARS);
    setSynthesisDraft(value.slice(0, MAX_TEXT_CHARS));
  }

  function synthesize() {
    if (!trimmed || synthesizing || !canSynthesize) return;
    void startSynthesis(trimmed);
  }

  const atLimit = text.length >= MAX_TEXT_CHARS;
  const disabled = !canSynthesize || synthesizing;

  return (
    <div className="space-y-3">
      <Textarea
        value={text}
        onChange={(e) => updateText(e.target.value)}
        placeholder={canSynthesize ? t.voice.tryIt.placeholder : !modelReady ? t.voice.tryIt.placeholderNoModel : t.voice.tryIt.placeholderNoSample}
        disabled={disabled}
        maxLength={MAX_TEXT_CHARS}
        lang={language()}
        spellCheck
        aria-label={t.voice.tryIt.title}
        className="min-h-44 resize-y rounded-xl bg-input px-4 py-3 text-[15px] leading-7"
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          const el = e.currentTarget;
          const next = el.value.slice(0, el.selectionStart) + pasted + el.value.slice(el.selectionEnd);
          if (next.length > MAX_TEXT_CHARS) {
            e.preventDefault();
            updateText(next);
          }
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            synthesize();
          }
        }}
      />
      <div className="flex flex-wrap gap-2">
        {t.voice.examples.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => updateText(example)}
            disabled={disabled}
            title={example}
            className="max-w-full cursor-pointer truncate rounded-full px-3 py-1 text-[12px] text-foreground/80 ring-1 ring-inset ring-border outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
          >
            {example}
          </button>
        ))}
      </div>
      {job && job.segments.length > 0 && (job.segments[0]?.total ?? 1) > 1 && <LiveSegmentsPlayer key={job.runId} segments={job.segments} generating />}
      {job ? (
        <SynthesisProgress startedAt={job.startedAt} chars={trimmed.length} chunk={job.chunk} cancelling={job.cancelling} cancelError={job.cancelError} onCancel={cancelSynthesis} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Text variant="caption" className={cn("min-w-0 tabular-nums", atLimit && "text-warning")} aria-live="polite">
            {[
              t.voice.tryIt.chars(formatInteger(text.length), formatInteger(MAX_TEXT_CHARS)),
              atLimit ? (truncated ? t.voice.tryIt.truncated : t.voice.tryIt.limitReached) : null,
              trimmed ? t.voice.tryIt.estimate(formatEta(estimateSeconds(trimmed.length))) : null,
              trimmed.length > CHUNK_CHARS ? t.voice.tryIt.parts(chunkCount(trimmed.length)) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <Button onClick={synthesize} disabled={!canSynthesize || !trimmed} className="ml-auto">
            <Wand2 /> {t.voice.tryIt.generate}
          </Button>
        </div>
      )}
      {error && (
        <Alert tone="destructive" onDismiss={clearSynthesisError}>
          <span className="whitespace-pre-line">{error}</span>
        </Alert>
      )}
    </div>
  );
}
