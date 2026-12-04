import { useEffect, useState } from "react";

import type { VoiceClone } from "@/lib/api";
import { t } from "@/i18n";
import type { ReferenceCandidate } from "@/components/voice-reference-picker";
import { Alert } from "@/components/ui/alert";
import { Segmented } from "@/components/ui/segmented";
import { PickPanel } from "./pick-panel";
import { RecordPanel } from "./record-panel";

type Mode = "pick" | "record";

export function ReferenceEditor({
  candidates,
  sttReady,
  onSaved,
  onBusyChange,
}: {
  candidates: ReferenceCandidate[];
  sttReady: boolean;
  onSaved: (clone: VoiceClone) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>(() => (candidates.length > 0 ? "pick" : "record"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  return (
    <div className="space-y-5">
      <Segmented<Mode>
        label={t.voice.editor.sourceLabel}
        value={mode}
        onChange={(next) => {
          if (busy || next === mode) return;
          setError(null);
          setMode(next);
        }}
        disabled={busy}
        options={[
          { value: "pick", label: t.voice.editor.pick, count: candidates.length },
          { value: "record", label: t.voice.editor.record },
        ]}
      />
      {mode === "pick" ? (
        <PickPanel candidates={candidates} sttReady={sttReady} onSaved={onSaved} onBusyChange={setBusy} onError={setError} />
      ) : (
        <RecordPanel onSaved={onSaved} onBusyChange={setBusy} onError={setError} />
      )}
      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          <span className="whitespace-pre-line">{error}</span>
        </Alert>
      )}
    </div>
  );
}
