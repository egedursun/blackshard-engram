import { useState, type ReactNode } from "react";
import { Download, Loader2, Pause, Play, RotateCcw, Trash2, X } from "lucide-react";

import { formatBytes, formatInteger } from "@/lib/format";
import { etaText } from "@/lib/engram";
import type { TransferStats } from "@/lib/use-transfer";
import { RingProgress } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { ConfirmDeleteDialog } from "./confirm-delete-dialog";

const SPACE_MARGIN = 512 * 1024 * 1024;

export interface InstallSpace {
  required: number;
  free: number | null;
}

export function spaceLow(space: InstallSpace | undefined): boolean {
  return !!space && space.free !== null && space.required > 0 && space.free < space.required + SPACE_MARGIN;
}

export function transferDetail(done: number, total: number, stats: TransferStats, speed: (value: string) => string): string {
  const parts = [`${formatBytes(done)} / ${formatBytes(total)}`];
  if (stats.bytesPerSecond !== null) parts.push(speed(formatBytes(stats.bytesPerSecond)));
  const eta = etaText(stats.etaMs);
  if (eta) parts.push(eta);
  return parts.join(" · ");
}

export function InstallCard({
  icon,
  title,
  body,
  active,
  percent,
  stageLabel,
  detail,
  actionLabel,
  retryLabel,
  onStart,
  startDisabled,
  notice,
  error,
  onDismissError,
  paused = false,
  downloaded = 0,
  stopping = null,
  onPause,
  onCancel,
  space,
}: {
  icon: ReactNode;
  title: string;
  body: ReactNode;
  active: boolean;
  percent: number | null;
  stageLabel: string;
  detail: string | null;
  actionLabel: string;
  retryLabel: string;
  onStart: () => void;
  startDisabled?: boolean;
  notice?: ReactNode;
  error: string | null;
  onDismissError: () => void;
  paused?: boolean;
  downloaded?: number;
  stopping?: "pause" | "cancel" | null;
  onPause?: () => void;
  onCancel?: () => void;
  space?: InstallSpace;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const low = spaceLow(space);
  const needed = space ? space.required + SPACE_MARGIN : 0;
  return (
    <>
      <ConfirmDeleteDialog
        open={confirmDiscard}
        title={t.ui.install.discardTitle}
        body={t.ui.install.discardBody(formatBytes(downloaded))}
        cancelLabel={t.common.cancel}
        confirmLabel={t.ui.install.discard}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onCancel?.();
        }}
      />
      <div className="gradient-ring relative overflow-hidden rounded-2xl p-5">
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 gap-4">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">{icon}</div>
            <div className="min-w-0 space-y-1.5">
              <Text variant="h2">{title}</Text>
              <Text variant="small" className="max-w-xl">
                {body}
              </Text>
            </div>
          </div>
          <div className="w-full shrink-0 md:w-72" aria-live="polite">
            {active || paused ? (
              <div className="space-y-3">
                <div className="flex items-center gap-4">
                  {percent === null ? (
                    <div className="grid size-[52px] shrink-0 place-items-center">
                      <Loader2 className="size-8 animate-spin text-brand-cyan" />
                    </div>
                  ) : (
                    <RingProgress value={percent} size={52} stroke={5} className="shrink-0">
                      <span className="font-mono text-[12px] font-semibold tabular-nums">{formatInteger(percent)}</span>
                    </RingProgress>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <Text variant="body" className={cn("font-medium", paused && !active ? "text-muted-foreground" : "text-foreground")}>
                      {active ? (stopping === "pause" ? t.ui.install.pausing : stopping === "cancel" ? t.ui.install.cancelling : stageLabel) : t.ui.install.paused}
                    </Text>
                    {detail && (
                      <Text variant="caption" className="font-mono tabular-nums">
                        {detail}
                      </Text>
                    )}
                  </div>
                </div>
                {active ? (
                  (onPause || onCancel) && (
                    <div className="flex justify-end gap-1.5">
                      {onPause && (
                        <Button variant="ghost" size="sm" onClick={onPause} disabled={stopping !== null}>
                          {stopping === "pause" ? <Loader2 className="animate-spin" /> : <Pause />} {t.ui.install.pause}
                        </Button>
                      )}
                      {onCancel && (
                        <Button variant="ghost" size="sm" onClick={onCancel} disabled={stopping !== null} className="text-muted-foreground hover:text-destructive">
                          {stopping === "cancel" ? <Loader2 className="animate-spin" /> : <X />} {t.ui.install.cancel}
                        </Button>
                      )}
                    </div>
                  )
                ) : (
                  <div className="flex gap-2">
                    <Button onClick={onStart} className="flex-1" disabled={startDisabled || low}>
                      {error ? <RotateCcw /> : <Play />} {error ? retryLabel : t.ui.install.resume}
                    </Button>
                    {onCancel && (
                      <Button variant="outline" size="icon" onClick={() => setConfirmDiscard(true)} aria-label={t.ui.install.discard} title={t.ui.install.discard}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <Button onClick={onStart} className="w-full" disabled={startDisabled || low}>
                {error ? <RotateCcw /> : <Download />} {error ? retryLabel : actionLabel}
              </Button>
            )}
            {space && !active && space.required > 0 && (
              <Text variant="caption" className={cn("mt-2 tabular-nums", low ? "text-destructive" : "")}>
                {low && space.free !== null
                  ? t.ui.install.spaceLow(formatBytes(needed), formatBytes(space.free))
                  : space.free !== null
                    ? t.ui.install.space(formatBytes(space.required), formatBytes(space.free))
                    : t.ui.install.spaceUnknown(formatBytes(space.required))}
              </Text>
            )}
          </div>
        </div>
        {notice}
        {error && (
          <Alert tone="destructive" className="relative mt-4" onDismiss={onDismissError}>
            <span className="whitespace-pre-line">{error}</span>
          </Alert>
        )}
      </div>
    </>
  );
}
