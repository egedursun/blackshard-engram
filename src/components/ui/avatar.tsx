import { UserRound } from "lucide-react";

import { initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { ShardAvatar } from "@/components/icons";

export function photoSrc(base64: string | null | undefined): string | null {
  return base64 ? `data:image/jpeg;base64,${base64}` : null;
}

export function Avatar({ seed, name, src, className }: { seed: string; name: string | null | undefined; src?: string | null; className?: string }) {
  if (src) return <img src={src} alt="" aria-hidden="true" className={cn("size-11 shrink-0 rounded-xl bg-muted object-cover ring-1 ring-inset ring-white/10", className)} />;
  if (!name?.trim()) {
    return (
      <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground", className)}>
        <UserRound className="size-[45%]" strokeWidth={1.5} />
      </span>
    );
  }
  return <ShardAvatar seed={seed} initial={initialOf(name)} className={className} />;
}
