import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function ActivityGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="rounded-xl bg-background/40 ring-1 ring-inset ring-border/60"
    >
      <h4 className="border-b border-border/50 px-3.5 py-2 text-[12px] font-medium text-foreground/80">
        {title}
      </h4>
      <div className="grid grid-cols-3 divide-x divide-border/50 max-sm:grid-cols-1 max-sm:divide-x-0 max-sm:divide-y">
        {children}
      </div>
    </section>
  );
}

export function StatTile({
  label,
  value,
  sub,
  live = false,
  muted = false,
}: {
  label: string;
  value: string;
  sub?: string;
  live?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="min-w-0 px-3.5 py-3">
      <p className="text-[11.5px] text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 flex items-center gap-1.5 truncate text-[17px] font-semibold tracking-tight tabular-nums",
          muted ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {live && (
          <span
            aria-hidden="true"
            className="size-2 shrink-0 animate-pulse rounded-full bg-brand-cyan motion-reduce:animate-none"
          />
        )}
        {value}
      </p>
      {sub && (
        <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
          {sub}
        </p>
      )}
    </div>
  );
}

export function MeterTile({
  label,
  used,
  limit,
  shown,
}: {
  label: string;
  used: number | null;
  limit: number;
  shown: [string, string];
}) {
  const ratio = used === null || limit <= 0 ? 0 : Math.min(1, used / limit);
  const tone = ratio >= 0.9 ? "bg-warning" : "bg-brand-violet";
  return (
    <div className="min-w-0 px-3.5 py-3">
      <p className="text-[11.5px] text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-[17px] font-semibold tracking-tight text-foreground tabular-nums">
        {shown[0]}
        <span className="text-[12.5px] font-normal text-muted-foreground">
          {" "}
          / {shown[1]}
        </span>
      </p>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used ?? undefined}
        className="mt-2 h-1 overflow-hidden rounded-full bg-border/60"
      >
        <div
          className={cn("h-full rounded-full transition-[width]", tone)}
          style={{ width: `${Math.max(ratio * 100, used ? 2 : 0)}%` }}
        />
      </div>
    </div>
  );
}
