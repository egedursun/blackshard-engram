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
