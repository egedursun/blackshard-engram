import type { Photo } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { PhotoImage } from "@/components/photo-image";

export function PersonAvatar({ id, name, photo, className }: { id: string; name: string; photo?: Photo; className?: string }) {
  if (photo) {
    return (
      <span aria-hidden="true" className={cn("relative block size-11 shrink-0 overflow-hidden rounded-xl bg-muted ring-1 ring-inset ring-white/10", className)}>
        <PhotoImage photo={photo} className="size-full object-cover" />
      </span>
    );
  }
  return <Avatar seed={id} name={name} className={cn("text-[13px]", className)} />;
}
