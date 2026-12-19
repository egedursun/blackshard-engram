import { useEffect, useRef, useState } from "react";
import { CloudUpload, Loader2, Lock, Power } from "lucide-react";

import { api, type CollectiveSyncProgress } from "@/lib/api";
import { finishLeave, leaveAfterSync, useLeaveRequest } from "@/lib/leave";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";

export function LeaveSyncDialog() {
  const request = useLeaveRequest();
  const [progress, setProgress] = useState<CollectiveSyncProgress | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<{ text: string; cause: unknown } | null>(null);
  const leaveNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    api
      .onCollectiveLeave(() => void leaveAfterSync("quit", () => api.collectiveLeaveSync(true), () => api.quitNow()).catch(() => undefined))
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    setProgress(null);
    setLeaving(false);
    setError(null);
    let finished = false;
    const proceed = async () => {
      if (finished) return;
      finished = true;
      setLeaving(true);
      try {
        await request.proceed();
        finishLeave();
      } catch (err) {
        window.clearInterval(timer);
        setError({ text: errorText(err), cause: err });
        setLeaving(false);
        finished = false;
      }
    };
    const timer = window.setInterval(() => {
      api.collectiveRunning(request.profiles).then(
        (still) => still.length === 0 && void proceed(),
        () => void proceed(),
      );
    }, 600);
    let stop: (() => void) | undefined;
    let cancelled = false;
    api
      .onCollectiveSync((p) => request.profiles.includes(p.profileId) && p.phase !== "done" && setProgress(p))
      .then((fn) => {
        if (cancelled) fn();
        else stop = fn;
      })
      .catch(() => undefined);
    leaveNow.current = () => void proceed();
    return () => {
      window.clearInterval(timer);
      cancelled = true;
      stop?.();
    };
  }, [request]);

  if (!request) return null;
  const L = t.collective.leave[request.kind];
  const phase = progress?.phase ?? "scan";
  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <Dialog open onOpenChange={() => undefined}>
      <DialogContent className="max-w-[440px]" hideClose onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <div className="px-7 pt-7 pb-6">
          <div className="flex items-start gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <CloudUpload className="size-5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>{L.title}</DialogTitle>
              <DialogDescription className="mt-1">{t.collective.leave.body}</DialogDescription>
            </div>
          </div>
          <div className="mt-5 space-y-1.5" aria-live="polite">
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="flex items-center gap-2 text-foreground">
                <Loader2 className="size-3.5 animate-spin text-brand-lavender" /> {t.collective.sync.phases[phase]}
              </span>
              {progress && phase === "upload" && <span className="text-muted-foreground tabular-nums">{t.collective.sync.uploaded(progress.done, progress.total)}</span>}
              {progress && phase === "index" && <span className="text-muted-foreground tabular-nums">{t.collective.sync.indexed(progress.done, progress.total)}</span>}
            </div>
            <Progress value={phase === "upload" || phase === "index" ? pct : phase === "commit" ? 100 : 0} />
          </div>
          {error && (
            <p role="alert" className="mt-3 text-[12.5px] leading-5 text-destructive">
              {error.text}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            {error && (
              <Button variant="ghost" disabled={leaving} onClick={() => request.cancel(error.cause)}>
                {t.common.cancel}
              </Button>
            )}
            <Button variant="outline" disabled={leaving} onClick={() => leaveNow.current()} className="text-warning ring-warning/40 hover:bg-warning/10 hover:text-warning">
              {leaving ? <Loader2 className="animate-spin" /> : request.kind === "lock" ? <Lock /> : <Power />} {L.skip}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
