import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export function Bar({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block animate-pulse rounded-md bg-white/[0.07] motion-reduce:animate-none", className)} />;
}

export function ListSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <ul role="status" aria-label={t.common.loading} aria-busy="true" className={cn("flex flex-col gap-0.5", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex flex-col gap-2 rounded-xl px-3.5 py-3">
          <Bar className={cn("h-3.5", i % 3 === 0 ? "w-2/5" : i % 3 === 1 ? "w-1/3" : "w-1/2")} />
          <Bar className="h-3 w-1/4" />
          <Bar className={cn("h-3", i % 2 ? "w-11/12" : "w-4/5")} />
        </li>
      ))}
    </ul>
  );
}

export function DetailSkeleton({ fields = ["w-[240px]", "w-full h-40"], className }: { fields?: string[]; className?: string }) {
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
