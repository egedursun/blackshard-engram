import { AlertTriangle, ChevronDown, RotateCcw, X } from "lucide-react";

import { useUi } from "./i18n";
import { cn } from "./utils";
import { Button } from "./button";
import { Text } from "./typography";

export function LoadError({ title, hint, detail, onRetry, compact = false, className }: { title: string; hint?: string; detail?: string | null; onRetry?: () => void; compact?: boolean; className?: string }) {
  const t = useUi();
  return (
    <div role="alert" className={cn("flex flex-col items-center text-center", compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-20", className)}>
      <span className={cn("grid place-items-center rounded-2xl bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25", compact ? "size-9" : "size-11")}>
        <AlertTriangle className={compact ? "size-4" : "size-5"} aria-hidden="true" />
      </span>
      <Text variant="h3" className={cn("text-balance", compact && "text-[14px]")}>{title}</Text>
      <Text variant="small" className={cn("max-w-md text-balance", compact && "text-[12.5px]")}>{hint ?? t.loadError.hint}</Text>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-1">
          <RotateCcw /> {t.common.retry}
        </Button>
      )}
      {detail && <DetailFold detail={detail} className="mt-1 max-w-md [&_p]:rounded-lg [&_p]:bg-muted/40 [&_p]:px-3 [&_p]:py-2 [&_p]:text-left [&_summary]:mx-auto [&_summary]:px-2 [&_summary]:py-1" />}
    </div>
  );
}

export function LoadNotice({ title, detail, onRetry, onDismiss, className }: { title: string; detail?: string | null; onRetry?: () => void; onDismiss?: () => void; className?: string }) {
  const t = useUi();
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
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label={t.common.close} title={t.common.close} className="hit-44 -my-0.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {detail && <DetailFold detail={detail} className="pl-[22px]" />}
    </div>
  );
}

export function DetailFold({ detail, className, ...rest }: { detail: string; className?: string; "data-detail"?: boolean }) {
  const t = useUi();
  return (
    <details data-detail={rest["data-detail"] || undefined} className={cn("group text-[12px] text-muted-foreground", className)}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 [&::-webkit-details-marker]:hidden">
        {t.loadError.detail}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <p className="mt-1.5 font-mono text-[11.5px] leading-5 [overflow-wrap:anywhere]">{detail}</p>
    </details>
  );
}

export function ErrorValue({ className }: { className?: string }) {
  const t = useUi();
  return (
    <span data-error-value className={cn("text-destructive/80", className)} title={t.loadError.valueUnknown}>
      —<span className="sr-only">{t.loadError.valueUnknown}</span>
    </span>
  );
}

export function PanelError({ title, hint, detail, onRetry, className }: { title: string; hint?: string; detail?: string | null; onRetry: () => void; className?: string }) {
  return (
    <div data-panel-error className={cn("grid min-h-[420px] place-items-center rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70", className)}>
      <LoadError title={title} hint={hint} detail={detail} onRetry={onRetry} />
    </div>
  );
}
