import { AlertTriangle, RotateCcw } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export function LoadError({ title, detail, onRetry, compact = false, className }: { title: string; detail?: string | null; onRetry?: () => void; compact?: boolean; className?: string }) {
  const U = t.ui.loadError;
  return (
    <div role="alert" className={cn("flex flex-col items-center text-center", compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-20", className)}>
      <span className={cn("grid place-items-center rounded-2xl bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25", compact ? "size-9" : "size-11")}>
        <AlertTriangle className={compact ? "size-4" : "size-5"} aria-hidden="true" />
      </span>
      <Text variant="h3" className={cn("text-balance", compact && "text-[14px]")}>{title}</Text>
      <Text variant="small" className={cn("max-w-md text-balance", compact && "text-[12.5px]")}>{U.hint}</Text>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-1">
          <RotateCcw /> {t.common.retry}
        </Button>
      )}
      {detail && (
        <details className="group mt-1 max-w-md text-[12px] text-muted-foreground">
          <summary className="cursor-pointer list-none rounded-md px-2 py-1 outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:py-3 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">{U.showDetail}</span>
            <span className="hidden group-open:inline">{U.hideDetail}</span>
          </summary>
          <p className="mt-1 rounded-lg bg-muted/40 px-3 py-2 text-left font-mono text-[11.5px] leading-5 [overflow-wrap:anywhere]">{detail}</p>
        </details>
      )}
    </div>
  );
}

export function ErrorValue({ className }: { className?: string }) {
  return (
    <span className={cn("text-destructive/80", className)} title={t.ui.loadError.valueUnknown}>
      —<span className="sr-only">{t.ui.loadError.valueUnknown}</span>
    </span>
  );
}

export function LoadNotice({ title, detail, onRetry, className }: { title: string; detail?: string | null; onRetry?: () => void; className?: string }) {
  const U = t.ui.loadError;
  return (
    <div role="alert" className={cn("rounded-lg bg-destructive/[0.06] px-3 py-2 ring-1 ring-inset ring-destructive/25", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] leading-5">
        <AlertTriangle className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />
        <span className="min-w-0 flex-1 font-medium text-foreground/90">{title}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="inline-flex cursor-pointer items-center gap-1 rounded-md font-medium text-foreground/85 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11">
            <RotateCcw className="size-3" aria-hidden="true" />
            {t.common.retry}
          </button>
        )}
      </div>
      {detail && (
        <details className="group pl-[22px] text-[12px] text-muted-foreground">
          <summary className="w-fit cursor-pointer list-none rounded-md outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:py-3 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">{U.showDetail}</span>
            <span className="hidden group-open:inline">{U.hideDetail}</span>
          </summary>
          <p className="mt-1 font-mono text-[11.5px] leading-5 [overflow-wrap:anywhere]">{detail}</p>
        </details>
      )}
    </div>
  );
}

export function PanelError({ title, detail, onRetry }: { title: string; detail: string; onRetry: () => void }) {
  return (
    <div className="grid min-h-[420px] place-items-center rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70">
      <LoadError title={title} detail={detail} onRetry={onRetry} />
    </div>
  );
}
