import { Loader2, X, type LucideIcon } from "lucide-react";

import { etaText, type EngramTransfer } from "@/lib/engram";
import { formatBytes, formatPercent } from "@/lib/format";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function EngramTransferProgress({ op, transfer, onCancel, cancelling, cancelError }: { op: "export" | "import"; transfer: EngramTransfer; onCancel: () => void; cancelling: boolean; cancelError: string | null }) {
  const label = transfer.phase ? t.engram.phase[op][transfer.phase] : t.engram.phase.preparing;
  const percent = transfer.percent;
  const eta = etaText(transfer.etaMs);
  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium text-foreground">
            <Loader2 className="size-4 shrink-0 animate-spin text-brand-cyan" aria-hidden="true" />
            <span className="truncate">{cancelling ? t.engram.phase.cancelling : label}</span>
          </span>
          {percent !== null && <span className="shrink-0 font-mono text-[13px] tabular-nums text-foreground">{formatPercent(Math.floor(percent))}</span>}
        </div>
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent !== null ? Math.floor(percent) : undefined}
          className="relative h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]"
        >
          {percent !== null ? (
            <div className="h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-300 ease-out" style={{ width: `${Math.max(1.5, percent)}%` }} />
          ) : (
            <div className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-transparent via-brand-cyan to-transparent" />
          )}
        </div>
        <p className="flex min-h-[18px] justify-between gap-3 text-[12px] text-muted-foreground tabular-nums">
          <span>{transfer.total > 0 ? `${formatBytes(transfer.done)} / ${formatBytes(transfer.total)}` : null}</span>
          <span>{eta}</span>
        </p>
        <InlineError message={cancelError} />
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-4">
        <p className="text-[12px] text-muted-foreground">{op === "export" ? t.engram.transfer.exportHint : t.engram.transfer.importHint}</p>
        <Button variant="ghost" onClick={onCancel} disabled={cancelling} className="shrink-0">
          <X /> {t.engram.transfer.cancel}
        </Button>
      </div>
    </div>
  );
}

export function EngramDialogHeader({ icon: Icon, title, description, tone = "brand" }: { icon: LucideIcon; title: string; description: string; tone?: "brand" | "danger" }) {
  return (
    <div className="flex items-start gap-4">
      <span
        className={
          tone === "danger"
            ? "grid size-11 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25"
            : "grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25"
        }
      >
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 pr-8">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="mt-1 break-words">{description}</DialogDescription>
      </div>
    </div>
  );
}

export function FieldMessage({ error, hint }: { error: string | null; hint?: string }) {
  return (
    <div className="min-h-[20px]" aria-live="assertive">
      {error ? <p className="text-[12.5px] leading-5 text-destructive">{error}</p> : hint ? <p className="text-[12px] leading-5 text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
