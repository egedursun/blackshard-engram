import { useState } from "react";
import { CloudUpload, KeyRound, Loader2, RefreshCw, Square, Trash2 } from "lucide-react";

import { api, type CollectiveNote } from "@/lib/api";
import { t } from "@/i18n";
import { formatBytes, formatDateTime } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Section } from "@/components/ui/section";
import { RemoveCopyDialog } from "./remove-copy-dialog";
import { SetupWizard } from "./setup-wizard";
import type { CollectiveState } from "./use-collective";

const NOTE_TONE: Record<CollectiveNote, "warning" | "destructive"> = { remoteDeleted: "warning", ancestorDeleted: "warning", expired: "warning", removed: "destructive", balanceOut: "warning", reservationShort: "warning", keyRotated: "warning" };

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[14px] font-medium text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

function Running({ state }: { state: CollectiveState }) {
  const Y = t.collective.sync;
  const { status, progress, refresh } = state;
  const action = useAction();
  const [stopping, setStopping] = useState(false);
  if (!status) return null;
  const busy = status.running || progress !== null;
  const phase = progress?.phase ?? "scan";
  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <Section
      title={Y.statusTitle}
      actions={
        busy ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setStopping(true);
              void action.run(() => api.collectiveCancelSync()).finally(() => setStopping(false));
            }}
            disabled={stopping}
          >
            {stopping ? <Loader2 className="animate-spin" /> : <Square />} {Y.stop}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void action.run(async () => {
                await api.collectiveSyncNow();
                await refresh();
              })
            }
          >
            <RefreshCw /> {Y.syncNow}
          </Button>
        )
      }
    >
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label={Y.lastSync} value={status.lastSyncAt ? formatDateTime(status.lastSyncAt) : Y.never} />
        <Fact label={Y.size} value={status.lastSyncAt ? formatBytes(status.bytes) : "—"} />
      </dl>
      {busy && (
        <div className="mt-4 space-y-1.5" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="flex items-center gap-2 text-foreground">
              <Loader2 className="size-3.5 animate-spin text-brand-lavender" /> {Y.phases[phase]}
            </span>
            {progress && phase === "upload" && <span className="text-muted-foreground tabular-nums">{Y.uploaded(progress.done, progress.total)}</span>}
          </div>
          <Progress value={phase === "upload" ? pct : phase === "commit" ? 100 : 0} />
        </div>
      )}
      {action.error && (
        <p role="alert" className="mt-3 text-[12.5px] leading-5 text-destructive">
          {action.error}
        </p>
      )}
    </Section>
  );
}

export function SyncPanel({ profileId, state, onBuy, onCredits }: { profileId: string; state: CollectiveState; onBuy: () => void; onCredits: () => void }) {
  const Y = t.collective.sync;
  const { status, refresh } = state;
  const [removing, setRemoving] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [done, setDone] = useState<"started" | "removed" | null>(null);

  if (!status) {
    return (
      <p className="flex items-center gap-2 py-10 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t.common.loading}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {done && (
        <Alert tone="success" onDismiss={() => setDone(null)} className="animate-panel-in">
          {done === "started" ? t.collective.setup.started : t.collective.remove.done}
        </Alert>
      )}
      {!status.configured && <Alert tone="warning">{Y.notConfigured}</Alert>}
      {status.note && (
        <Alert tone={NOTE_TONE[status.note]}>
          <span className="flex flex-wrap items-center justify-between gap-3">
            {Y.notes[status.note]}
            {status.note === "keyRotated" && (
              <Button size="sm" variant="outline" onClick={onCredits}>
                <KeyRound /> {Y.enterNewKey}
              </Button>
            )}
          </span>
        </Alert>
      )}
      {status.passwordWaiting && <Alert tone="info">{Y.passwordWaiting}</Alert>}
      {status.lastError && <Alert tone="destructive">{status.lastError}</Alert>}

      {status.configured &&
        (status.started ? (
          <Running state={state} />
        ) : (
          status.note !== "removed" && (
            <Section title={Y.introTitle} description={Y.introBody}>
              <Button onClick={() => setWizard(true)} className="h-10 px-5">
                <CloudUpload /> {Y.start}
              </Button>
            </Section>
          )
        ))}

      {status.started && (
        <Section title={Y.danger.title} description={Y.danger.description} className="border-t-destructive/50">
          <Button variant="destructive" onClick={() => setRemoving(true)}>
            <Trash2 /> {Y.danger.action}
          </Button>
        </Section>
      )}

      <SetupWizard
        purpose="sync"
        open={wizard}
        state={state}
        onClose={() => setWizard(false)}
        onBuy={onBuy}
        onDone={() => {
          setWizard(false);
          setDone("started");
        }}
      />

      <RemoveCopyDialog
        profileId={profileId}
        open={removing}
        onClose={() => setRemoving(false)}
        onRemoved={() => {
          setRemoving(false);
          setDone("removed");
          void refresh();
        }}
      />
    </div>
  );
}
