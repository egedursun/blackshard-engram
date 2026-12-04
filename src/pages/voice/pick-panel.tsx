import { useEffect, useState } from "react";
import { Loader2, Wand2 } from "lucide-react";

import { api, toBackendError, type VoiceClone } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { t } from "@/i18n";
import { ConsentCheck } from "@/components/clone/consent-check";
import { VoiceReferencePicker, type ReferenceCandidate } from "@/components/voice-reference-picker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export function PickPanel({
  candidates,
  sttReady,
  onSaved,
  onBusyChange,
  onError,
}: {
  candidates: ReferenceCandidate[];
  sttReady: boolean;
  onSaved: (clone: VoiceClone) => void;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const [selected, setSelected] = useState<ReferenceCandidate | null>(null);
  const [consent, setConsent] = useState(false);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    onBusyChange(preparing);
  }, [preparing, onBusyChange]);

  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  async function applySelected() {
    if (!selected || !consent || preparing) return;
    onError(null);
    setPreparing(true);
    try {
      onSaved(await api.createVoiceCloneFromEntry(selected.kind, selected.key));
    } catch (err) {
      onError(toBackendError(err).message);
      setPreparing(false);
    }
  }

  return (
    <div className="space-y-4">
      {!sttReady && (
        <Alert tone="warning" title={t.voice.editor.sttTitle}>
          {t.voice.editor.sttBody}
        </Alert>
      )}
      <Text variant="small">{t.voice.editor.pickHint}</Text>
      <VoiceReferencePicker candidates={candidates} selectedId={selected?.id ?? null} onSelect={setSelected} disabled={preparing || !sttReady} />
      <div className="flex flex-col gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 space-y-3">
          <Text variant="small" className="text-foreground/90">
            {selected ? (
              <>
                {t.voice.editor.selected}{" "}
                <span className="font-medium text-foreground">
                  {selected.kind === "answer" ? t.voice.editor.selectedAnswer(selected.label) : t.voice.editor.selectedMemory(selected.label)}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatClock(selected.durationMs)}
                  {selected.fit === "trim" ? ` · ${t.voice.editor.willTrim}` : ""}
                </span>
              </>
            ) : (
              t.voice.editor.pickPrompt
            )}
          </Text>
          <ConsentCheck checked={consent} onChange={setConsent} disabled={!selected || preparing}>
            {t.voice.consent}
          </ConsentCheck>
        </div>
        <Button onClick={() => void applySelected()} disabled={!selected || !consent || preparing || !sttReady} className="shrink-0">
          {preparing ? <Loader2 className="animate-spin" /> : <Wand2 />}
          {preparing ? t.voice.editor.preparing : t.voice.editor.useAsSample}
        </Button>
      </div>
      {preparing && <Text variant="caption">{t.voice.editor.preparingHint}</Text>}
    </div>
  );
}
