import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export function DraftBadge({ label = t.questions.draft, className }: { label?: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-background/90 px-2 py-0.5 text-[11px] leading-4 font-medium text-warning ring-1 ring-inset ring-warning/45",
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
      {label}
    </span>
  );
}

export function DraftDot({ label }: { label: string }) {
  return (
    <span className="absolute -top-1 -right-1 size-2.5 rounded-full bg-warning ring-2 ring-background" title={label}>
      <span className="sr-only">{label}</span>
    </span>
  );
}
