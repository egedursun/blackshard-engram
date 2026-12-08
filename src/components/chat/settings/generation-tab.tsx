import { useCallback, useEffect, useState } from "react";
import { Brush, Cpu, Download, HardDrive, Loader2, Pause, Play, RotateCcw, Trash2, X } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type GenerationStatus, type ImageInstallProgress } from "@/lib/api";
import { formatBytes, formatInteger } from "@/lib/format";
import { useInstallTask } from "@/lib/use-install-task";
import { subscribe } from "@/lib/use-transfer";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { spaceLow, transferDetail } from "@/components/clone/install-card";
import { RingProgress } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";

function Fact({ icon, label, value, warn }: { icon: React.ReactNode; label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex items-start gap-3 rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
      <span className={cn("mt-0.5 shrink-0", warn ? "text-warning" : "text-brand-lavender")}>{icon}</span>
      <span className="min-w-0 space-y-0.5">
        <span className="block text-[11.5px] text-muted-foreground">{label}</span>
        <span className={cn("block text-[13px] leading-5", warn ? "text-warning" : "text-foreground")}>{value}</span>
      </span>
    </div>
  );
}

function Progress({
  active,
  percent,
  label,
  detail,
  note,
  stopping,
  error,
  partialBytes,
  canStart,
  onStart,
  onPause,
  onCancel,
  onDismissError,
}: {
  active: boolean;
  percent: number | null;
  label: string;
  detail: string | null;
  note: string;
  stopping: "pause" | "cancel" | null;
  error: string | null;
  partialBytes: number;
  canStart: boolean;
  onStart: () => void;
  onPause: () => void;
  onCancel: () => void;
  onDismissError: () => void;
}) {
  const I = t.ui.install;
  const [discard, setDiscard] = useState(false);
  const paused = !active && partialBytes > 0;
  return (
    <div className="space-y-3 rounded-xl bg-card/50 p-3.5 ring-1 ring-inset ring-border/60" aria-live="polite">
      <div className="flex items-center gap-3.5">
        {percent === null ? (
          <span className="grid size-11 shrink-0 place-items-center">
            <Loader2 className="size-6 animate-spin text-brand-cyan motion-reduce:animate-none" />
          </span>
        ) : (
          <RingProgress value={percent} size={44} stroke={4} className="shrink-0">
            <span className="font-mono text-[11px] font-semibold tabular-nums">{formatInteger(Math.floor(percent))}</span>
          </RingProgress>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className={cn("truncate text-[13px] font-medium", active ? "text-foreground" : "text-muted-foreground")}>
            {active ? (stopping === "pause" ? I.pausing : stopping === "cancel" ? I.cancelling : label) : paused ? I.paused : label}
          </p>
          {detail && <p className="truncate font-mono text-[11.5px] text-muted-foreground tabular-nums">{detail}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {active ? (
            <>
              <Button variant="ghost" size="sm" onClick={onPause} disabled={stopping !== null}>
                {stopping === "pause" ? <Loader2 className="animate-spin" /> : <Pause />} {I.pause}
              </Button>
              <Button variant="ghost" size="icon" onClick={onCancel} disabled={stopping !== null} aria-label={I.cancel} title={I.cancel} className="text-muted-foreground hover:text-destructive">
                {stopping === "cancel" ? <Loader2 className="animate-spin" /> : <X />}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={onStart} disabled={!canStart}>
                {error ? <RotateCcw /> : <Play />} {error ? t.common.retry : I.resume}
              </Button>
              {paused && (
                <Button variant="ghost" size="icon" onClick={() => setDiscard(true)} aria-label={I.discard} title={I.discard} className="text-muted-foreground hover:text-destructive">
                  <Trash2 />
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <p className="text-[12px] leading-5 text-muted-foreground">{note}</p>
      {error && (
        <Alert tone="destructive" onDismiss={onDismissError}>
          <span className="whitespace-pre-line">{error}</span>
        </Alert>
      )}
      <ConfirmDeleteDialog
        open={discard}
        title={I.discardTitle}
        body={I.discardBody(formatBytes(partialBytes))}
        cancelLabel={t.common.cancel}
        confirmLabel={I.discard}
        onCancel={() => setDiscard(false)}
        onConfirm={() => {
          setDiscard(false);
          onCancel();
        }}
      />
    </div>
  );
}

export function GenerationTab() {
  const G = t.chat.settings.generation;
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState<"ask" | "running" | null>(null);
  const [switching, setSwitching] = useState(false);

  const load = useCallback(() => {
    api.generationStatus().then(
      (s) => {
        setStatus(s);
        setLoadError(null);
      },
      (err) => setLoadError(toBackendError(err).message),
    );
  }, []);

  useEffect(() => {
    load();
    return subscribe(api.onGenerationChanged(setStatus));
  }, [load]);

  const image = status?.image ?? null;
  const task = useInstallTask<GenerationStatus, ImageInstallProgress>({
    kind: "image",
    status,
    onStatus: setStatus,
    running: (s) => s.image.installing,
    fetchStatus: api.generationStatus,
    run: api.generationImageInstall,
    listen: api.onImageInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });

  if (loadError) return <ErrorNote>{loadError}</ErrorNote>;
  if (!status || !image) {
    return (
      <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {G.loading}
      </p>
    );
  }

  const installing = task.active || image.installing;
  const partial = !image.ready && image.downloadedBytes > 0;
  const left = Math.max(0, image.expectedBytes - image.downloadedBytes);
  const runtime = Math.max(0, image.requiredBytes - left);
  const accelerator = G.accelerators[image.accelerator] ?? G.accelerators.cpu;
  const slow = image.accelerator === "cpu";
  const space = { required: image.requiredBytes, free: image.freeBytes };
  const onDisk = image.modelsReady || image.runtimeReady || image.downloadedBytes > 0;

  async function setEnabled(next: boolean) {
    setActionError(null);
    if (next && !image?.ready) {
      setAsking(true);
      return;
    }
    setSwitching(true);
    try {
      setStatus(await api.generationImageSet(next));
    } catch (err) {
      setActionError(toBackendError(err).message);
    } finally {
      setSwitching(false);
    }
  }

  async function remove() {
    setRemoving("running");
    setActionError(null);
    try {
      setStatus(await api.generationImageRemove());
    } catch (err) {
      setActionError(toBackendError(err).message);
    } finally {
      setRemoving(null);
    }
  }

  const stageLabel = task.progress?.stage === "runtime" ? G.installingRuntime : task.progress ? G.downloading : G.connecting;
  const total = task.progress?.totalBytes || image.expectedBytes;
  const done = task.progress?.downloadedBytes ?? image.downloadedBytes;
  const measured = task.progress?.stage !== "runtime";

  return (
    <div className="space-y-6">
      <p className="text-[12.5px] leading-5 text-muted-foreground">{G.hint}</p>

      <section className="space-y-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <Brush className="size-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <h3 className="text-[13.5px] font-medium text-foreground">{G.image.title}</h3>
              <p className="text-[12.5px] leading-5 text-muted-foreground">{G.image.description}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            {(switching || installing) && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
            <Toggle hideLabel checked={status.imageEnabled} onChange={(next) => void setEnabled(next)} label={G.image.title} disabled={!image.supported || installing || switching || removing === "running"} />
          </div>
        </div>
        {!image.supported && <p className="text-[12.5px] leading-5 text-warning">{G.unsupported}</p>}
        {image.supported && !image.engineAvailable && <p className="text-[12.5px] leading-5 text-warning">{G.engineMissing}</p>}
        {image.ready && <p className="text-[12px] text-muted-foreground">{G.installedOn(accelerator)}</p>}
        {(installing || partial || task.error) && (
          <Progress
            active={installing}
            percent={measured && total > 0 ? Math.min(100, (done / total) * 100) : null}
            label={stageLabel}
            detail={measured ? transferDetail(done, total, task.stats, G.speed) : G.runtimeDetail}
            note={G.install.body(formatBytes(image.expectedBytes))}
            stopping={task.stopping}
            error={task.error}
            partialBytes={image.downloadedBytes}
            canStart={!spaceLow(space) && image.engineAvailable}
            onStart={task.start}
            onPause={task.pause}
            onCancel={task.cancel}
            onDismissError={task.dismissError}
          />
        )}
        {onDisk && !installing && (
          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
            <p className="min-w-0 text-[12px] text-muted-foreground">{G.removeHint}</p>
            <Button variant="ghost" size="sm" onClick={() => setRemoving("ask")} disabled={removing === "running"} className="shrink-0 hover:text-destructive">
              {removing === "running" ? <Loader2 className="animate-spin" /> : <Trash2 />} {G.remove}
            </Button>
          </div>
        )}
      </section>

      {actionError && <ErrorNote>{actionError}</ErrorNote>}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{G.confirm.title}</AlertDialogTitle>
            <AlertDialogDescription>{G.confirm.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2.5">
            <Fact icon={<Download className="size-4" />} label={G.confirm.download} value={G.confirm.downloadValue(formatBytes(left), formatBytes(runtime))} />
            <Fact
              icon={<HardDrive className="size-4" />}
              label={G.confirm.space}
              value={image.freeBytes !== null ? G.confirm.spaceValue(formatBytes(image.requiredBytes), formatBytes(image.freeBytes)) : formatBytes(image.requiredBytes)}
              warn={spaceLow(space)}
            />
            <Fact icon={<Cpu className="size-4" />} label={G.confirm.runsOn} value={slow ? G.confirm.cpuSlow : accelerator} warn={slow} />
          </div>
          <p className="text-[12px] leading-5 text-muted-foreground">{G.confirm.note}</p>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={spaceLow(space) || !image.engineAvailable}
              onClick={() => {
                setAsking(false);
                task.start();
              }}
            >
              <Download /> {G.download}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmDeleteDialog
        open={removing === "ask"}
        title={G.removeConfirm.title}
        body={G.removeConfirm.body(formatBytes(image.expectedBytes))}
        cancelLabel={t.common.cancel}
        confirmLabel={G.remove}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
