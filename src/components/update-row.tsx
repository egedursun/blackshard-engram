import { ArrowUpRight, Hourglass, LoaderCircle, RefreshCw, RotateCw } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/lib/format";
import { isRemote } from "@/lib/preview-flag";
import { useEffect } from "react";

import { percentOf, showRow, updates, useUpdates } from "@/lib/use-updates";
import type { UpdateStatus } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { Progress } from "@/components/ui/progress";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";

function headline(s: UpdateStatus): string {
  const L = t.updates.row;
  const percent = percentOf(s);
  switch (s.phase) {
    case "checking":
      return L.checking;
    case "downloading":
      return percent === null ? L.downloading : L.downloadingPercent(percent);
    case "ready":
      return L.ready(s.version ?? "");
    case "installing":
      return t.updates.notice.installing;
    case "available":
      return L.available(s.version ?? "");
    case "current":
      return L.current;
    default:
      return s.lastCheck ? L.lastCheck(formatRelative(s.lastCheck)) : L.never;
  }
}

function note(s: UpdateStatus): string | null {
  const L = t.updates.row;
  if (s.managed === "off") return L.off;
  if (s.managed === "unconfigured") return L.unconfigured;
  const manual = s.selfUpdate ? null : s.page ? L.manual : L.manualManaged;
  if (s.managed === "organization") return manual ? `${L.organization} ${manual}` : L.organization;
  return manual;
}

export function UpdateRow({ className }: { className?: string }) {
  const status = useUpdates();
  const link = useOpenLink();
  const L = t.updates.row;
  useEffect(() => (isRemote ? undefined : showRow()), []);
  const frame = cn("rounded-xl bg-background/40 p-3.5 ring-1 ring-inset ring-border/60", className);
  if (isRemote) {
    return (
      <div className={frame}>
        <p className="text-[13px] font-medium text-foreground">{L.title}</p>
        <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{L.phone}</p>
      </div>
    );
  }
  if (!status) return null;
  const canCheck = status.managed === "official" || status.managed === "organization";
  const checking = status.phase === "checking";
  const working = checking || status.phase === "downloading" || status.phase === "installing";
  const percent = percentOf(status);
  const showLast = status.lastCheck !== null && !["idle", "failed", "off"].includes(status.phase);
  const failure = status.failure && status.asked ? t.updates.failures[status.failure] : null;
  const waiting = status.phase === "ready" && status.waiting ? t.updates.notice.waiting(t.updates.jobs[status.waiting]) : null;

  return (
    <div className={frame} data-testid="update-row">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">{L.title}</p>
          <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground" aria-live="polite">
            {headline(status)}
            {showLast && status.lastCheck !== null && <span className="text-muted-foreground/70"> · {L.lastCheck(formatRelative(status.lastCheck))}</span>}
          </p>
        </div>
        {canCheck && status.phase !== "ready" && status.phase !== "installing" && !(status.phase === "available" && status.page) && (
          <Button variant="outline" size="sm" disabled={working} onClick={() => void updates.check()}>
            {checking ? <LoaderCircle className="animate-spin" /> : <RefreshCw />} {checking ? L.checking : L.check}
          </Button>
        )}
        {status.phase === "ready" && (
          <Button size="sm" disabled={waiting !== null} onClick={() => void updates.install()}>
            <RotateCw /> {t.updates.notice.restart}
          </Button>
        )}
        {status.phase === "available" && status.page && (
          <Button variant="outline" size="sm" onClick={() => link.open(status.page, ["https:"])}>
            {t.updates.notice.openPage} <ArrowUpRight />
          </Button>
        )}
      </div>
      {status.phase === "downloading" && <Progress value={percent ?? 0} className="mt-3" aria-label={L.downloading} />}
      {waiting && (
        <p className="mt-2.5 flex items-start gap-2 text-[12px] leading-5 text-amber-100/90">
          <Hourglass className="mt-0.5 size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
          {waiting}
        </p>
      )}
      {failure && <InlineError className="mt-2.5" message={failure} onRetry={status.phase !== "ready" && canCheck ? () => void updates.check() : undefined} />}
      <LinkFailed show={link.failed !== null} />
      {note(status) && <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground/80">{note(status)}</p>}
    </div>
  );
}
