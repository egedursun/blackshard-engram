import { useEffect, useState, type ReactNode } from "react";

import { useUi } from "./i18n";
import { cn } from "./utils";

export function Bar({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block animate-pulse rounded-md bg-white/[0.07] motion-reduce:animate-none", className)} />;
}

export function ListSkeleton({ rows = 6, lines = 3, lead = false, className }: { rows?: number; lines?: 1 | 2 | 3; lead?: boolean; className?: string }) {
  const t = useUi();
  return (
    <ul role="status" aria-label={t.common.loading} aria-busy="true" className={cn("flex flex-col gap-0.5", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className={cn("flex gap-3 rounded-xl px-3.5", lines === 1 ? "items-center py-2.5" : "py-3")}>
          {lead && <Bar className={cn("shrink-0 rounded-lg", lines === 1 ? "size-7" : "size-9")} />}
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Bar className={cn("h-3.5", i % 3 === 0 ? "w-2/5" : i % 3 === 1 ? "w-1/3" : "w-1/2")} />
            {lines > 1 && <Bar className="h-3 w-1/4" />}
            {lines > 2 && <Bar className={cn("h-3", i % 2 ? "w-11/12" : "w-4/5")} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PanelSkeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  const t = useUi();
  return (
    <div role="status" aria-label={t.common.loading} aria-busy="true" className={cn("flex flex-col gap-2.5 py-1", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Bar key={i} className={cn("h-3.5", i === 0 ? "w-1/3" : i % 2 ? "w-11/12" : "w-3/4")} />
      ))}
    </div>
  );
}

export function Delayed({ ms = 150, children }: { ms?: number; children: ReactNode }) {
  const t = useUi();
  const [shown, setShown] = useState(ms <= 0);
  useEffect(() => {
    if (ms <= 0) return;
    const id = window.setTimeout(() => setShown(true), ms);
    return () => window.clearTimeout(id);
  }, [ms]);
  return shown ? <>{children}</> : <span role="status" aria-label={t.common.loading} aria-busy="true" className="sr-only" />;
}

export function DetailSkeleton({ fields = ["w-[240px]", "w-full h-40"], className }: { fields?: string[]; className?: string }) {
  const t = useUi();
  return (
    <div role="status" aria-label={t.common.loading} aria-busy="true" className={cn("max-w-[680px] space-y-6 pt-2", className)}>
      <div className="space-y-3">
        <Bar className="h-3 w-28" />
        <Bar className="h-7 w-2/3" />
        <Bar className="h-5 w-80 max-w-full" />
        <Bar className="h-3.5 w-96 max-w-full" />
      </div>
      {fields.map((f, i) => (
        <div key={i} className="space-y-2">
          <Bar className="h-3 w-20" />
          <Bar className={cn("h-10", f)} />
        </div>
      ))}
    </div>
  );
}

export function ValueSkeleton({ className }: { className?: string }) {
  const t = useUi();
  return (
    <span role="status" aria-label={t.common.loading} data-value-skeleton className="inline-flex items-center align-middle">
      <Bar className={cn("inline-block h-[0.8em] w-10", className)} />
    </span>
  );
}

export function BlockSkeleton({ blocks = 2, className }: { blocks?: number; className?: string }) {
  const t = useUi();
  return (
    <div role="status" aria-label={t.common.loading} aria-busy="true" data-block-skeleton className={cn("space-y-4", className)}>
      {Array.from({ length: blocks }, (_, i) => (
        <div key={i} className="flex items-start gap-4 rounded-2xl bg-card/30 px-5 py-4 ring-1 ring-inset ring-border/70">
          <Bar className="size-9 shrink-0 rounded-xl" />
          <span className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
            <Bar className={cn("h-3.5", i % 2 ? "w-1/4" : "w-1/3")} />
            <Bar className="h-3 w-3/4" />
            <Bar className="h-3 w-1/2" />
          </span>
          <Bar className="h-8 w-24 shrink-0" />
        </div>
      ))}
    </div>
  );
}
