import { cn } from "./utils";

export function Level({ label, value, step, shown, onChange, className }: { label: string; value: number; step: number; shown: string; onChange: (next: number) => void; className?: string }) {
  return (
    <span className={cn("flex w-[220px] items-center gap-3", className)}>
      <input
        type="range"
        min={0}
        max={1}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={shown}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="h-1 min-w-0 flex-1 cursor-pointer accent-[var(--brand-violet)]"
      />
      <span data-level className="w-10 shrink-0 text-right text-[12px] text-muted-foreground tabular-nums">
        {shown}
      </span>
    </span>
  );
}
