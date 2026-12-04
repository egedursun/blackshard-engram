import type * as React from "react";

export function MetricChip({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div data-slot="metric" className="flex items-baseline gap-2 rounded-lg border border-border/70 bg-background/40 px-3 py-2">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <span className="font-mono text-[13px] font-medium text-foreground tabular-nums">{value}</span>
    </div>
  );
}
