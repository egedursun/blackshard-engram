import { useState } from "react";
import { ImageOff } from "lucide-react";

import { convertFileSrc, type Photo } from "@/lib/api";
import { isPreview } from "@/lib/preview-flag";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export function photoSource(photo: Photo): string | null {
  if (!photo.path) return null;
  if (isPreview) return photo.path.startsWith("/") || /^https?:\/\//.test(photo.path) ? photo.path : null;
  return convertFileSrc(photo.path);
}

export function PhotoImage({
  photo,
  className,
  fallbackClassName,
}: {
  photo: Photo;
  className?: string;
  fallbackClassName?: string;
}) {
  const src = photoSource(photo);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <div
        role="img"
        aria-label={photo.caption ? t.photos.loadFailedWithCaption(photo.caption) : t.photos.loadFailed}
        className={cn(
          "flex flex-col items-center justify-center gap-2 bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_oklab,var(--brand-violet)_14%,transparent),transparent_70%)] bg-card/60 text-muted-foreground",
          className,
          fallbackClassName,
        )}
      >
        <ImageOff className="size-6 opacity-70" aria-hidden="true" />
        <span className="text-[12px]">{t.photos.loadFailed}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={photo.caption ?? ""}
      loading="lazy"
      decoding="async"
      draggable={false}
      onLoad={() => setLoadedSrc(src)}
      onError={() => setFailedSrc(src)}
      className={cn("object-cover", loadedSrc !== src && "animate-pulse bg-foreground/[0.06]", className)}
    />
  );
}
