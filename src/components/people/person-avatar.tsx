import type { Photo } from "@/lib/api";
import { initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { ShardAvatar } from "@/components/icons";
import { PhotoImage } from "@/components/photo-image";

export function PersonAvatar({ id, name, photo, className }: { id: string; name: string; photo?: Photo; className?: string }) {
  if (photo) {
    return (
      <span aria-hidden="true" className={cn("relative block size-11 shrink-0 overflow-hidden rounded-xl bg-muted ring-1 ring-inset ring-white/10", className)}>
        <PhotoImage photo={photo} className="size-full object-cover" />
      </span>
    );
  }
  return <ShardAvatar seed={id} initial={initialOf(name)} className={cn("text-[13px]", className)} />;
}
