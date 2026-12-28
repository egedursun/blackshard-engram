import { ImageOff } from "lucide-react";

import { cn } from "../../utils";
import type { Photo } from "./api";

export function PhotoImage({ photo, className, fallbackClassName }: { photo: Photo; className?: string; fallbackClassName?: string }) {
  return (
    <div role="img" aria-label={photo.caption ?? ""} className={cn("grid place-items-center bg-muted/40 text-muted-foreground", fallbackClassName ?? className)}>
      <ImageOff className="size-5" />
    </div>
  );
}
