import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Clapperboard, RotateCcw, ScanFace, Volume2 } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type PerceptionStatus, type TalkStatus } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import { describeMedia } from "@/lib/search-view";
import { useSearchStatus } from "@/lib/use-search-status";
import { subscribe } from "@/lib/use-transfer";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { EngineSection, type Engine } from "@/components/engine-section";
import { MemoryIndexProgress } from "@/components/memory-index-progress";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";

const ENGINE: Engine<PerceptionStatus> = {
  kind: "perception",
  icon: Clapperboard,
  status: (s) => s.engine,
  enabled: (s) => s.enabled,
  fetchStatus: api.perceptionStatus,
  install: api.perceptionInstall,
  set: api.perceptionSet,
  remove: api.perceptionRemove,
  listen: api.onPerceptionInstallProgress,
};

function ReadAloud({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const V = t.chat.settings.voice;
  return (
    <section className="flex items-start justify-between gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
      <div className="flex min-w-0 gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <Volume2 className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-[13.5px] font-medium text-foreground">{V.autoSpeak}</h3>
          <p className="text-[12.5px] leading-5 text-muted-foreground">{V.autoSpeakHint}</p>
        </div>
      </div>
      <div className="shrink-0 pt-0.5">
        <Toggle hideLabel checked={checked} onChange={onChange} label={V.autoSpeak} />
      </div>
    </section>
  );
}

function TalkingFace({ value, onChange }: { value: boolean | null; onChange: (next: boolean) => void }) {
  const V = t.chat.settings.voice;
  const [status, setStatus] = useState<TalkStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .talkStatus()
      .then((s) => alive && setStatus(s))
      .catch((err) => alive && setError(toBackendError(err).message));
    return () => {
      alive = false;
    };
  }, []);
  const ready = status?.ready === true;
  const checked = ready && (value ?? status?.recommended ?? false);
  const note = !status ? (error ? null : V.talkingFaceMeasuring) : !ready ? V.talkingFaceMissing : status.recommended === null ? null : status.recommended ? V.talkingFaceFast : V.talkingFaceSlow;
  return (
    <section className="flex items-start justify-between gap-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
      <div className="flex min-w-0 gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
          <ScanFace className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-[13.5px] font-medium text-foreground">{V.talkingFace}</h3>
          <p className="text-[12.5px] leading-5 text-muted-foreground">{V.talkingFaceHint}</p>
          {note && <p className="text-[12px] leading-5 text-muted-foreground/80">{note}</p>}
          {error && <ErrorNote>{error}</ErrorNote>}
        </div>
      </div>
      <div className="shrink-0 pt-0.5">
        <Toggle hideLabel checked={checked} onChange={onChange} label={V.talkingFace} disabled={!ready} />
      </div>
    </section>
  );
}

function Indexing({ status }: { status: PerceptionStatus }) {
  const P = t.chat.settings.media.perception;
  const search = useSearchStatus();
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  if (!status.enabled) return null;
  const media = search.status?.media ?? null;
  const view = describeMedia(search.status);
  const stats = media?.stats ?? null;

  async function retry() {
    setError(null);
    setRetrying(true);
    try {
      await api.perceptionRetry();
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRetrying(false);
    }
  }

  const summary = stats && stats.files > 0 ? P.stats(formatInteger(stats.described), formatInteger(stats.files), formatInteger(stats.captions)) : P.empty;
  const settled = !view?.active && media?.phase !== "failed";
  return (
    <div className="space-y-2.5 rounded-lg bg-card/50 px-3.5 py-3 ring-1 ring-inset ring-border/60" aria-live="polite">
      {view?.active ? (
        <MemoryIndexProgress view={view} />
      ) : media?.phase === "failed" && media.error ? (
        <p className="flex items-start gap-2 text-[12.5px] leading-5 text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {t.overview.memoryIndex.mediaStopped(media.error)}
        </p>
      ) : null}
      {settled && (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground tabular-nums">
          {stats && stats.files > 0 && stats.described === stats.files ? <CheckCircle2 className="size-3.5 shrink-0 text-success" /> : <CircleDashed className="size-3.5 shrink-0" />} {summary}
        </p>
      )}
      {stats && stats.failed > 0 && !view?.active && (
        <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-2.5">
          <p className="min-w-0 text-[12px] leading-5 text-warning">{P.someFailed(stats.failed)}</p>
          <Button variant="ghost" size="sm" onClick={() => void retry()} disabled={retrying} className="shrink-0">
            <RotateCcw /> {P.retry}
          </Button>
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

function Perception() {
  const [status, setStatus] = useState<PerceptionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.perceptionStatus().then(setStatus, (err) => setError(toBackendError(err).message));
  }, []);
  useEffect(() => {
    load();
    return subscribe(api.onPerceptionChanged(setStatus));
  }, [load]);
  if (!status) return error ? <LoadError compact title={t.ui.loadError.section} detail={error} onRetry={() => {
    setError(null);
    load();
  }} className="py-4" /> : <Delayed><PanelSkeleton lines={2} /></Delayed>;
  return (
    <EngineSection copy={t.chat.settings.media.perception} engine={ENGINE} status={status} onStatus={setStatus}>
      <Indexing status={status} />
    </EngineSection>
  );
}

export function MediaTab({
  autoSpeak,
  onAutoSpeak,
  talkingFace,
  onTalkingFace,
}: {
  autoSpeak: boolean;
  onAutoSpeak: (next: boolean) => void;
  talkingFace: boolean | null;
  onTalkingFace: (next: boolean) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] leading-5 text-muted-foreground">{t.chat.settings.media.hint}</p>
      <ReadAloud checked={autoSpeak} onChange={onAutoSpeak} />
      <TalkingFace value={talkingFace} onChange={onTalkingFace} />
      <Perception />
    </div>
  );
}
