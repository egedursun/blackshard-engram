import type { PhotoCrop } from "@/lib/api";
import { cropStyle, profilePhotoUrl, useProfilePhoto } from "@/lib/profile-photo";
import { cn } from "@/lib/utils";
import { ShardAvatar } from "@/components/icons";

export function CroppedPhoto({ src, crop, className }: { src: string; crop: PhotoCrop; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative block size-11 shrink-0 overflow-hidden rounded-xl bg-muted shadow-[0_8px_20px_-10px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-white/10", className)}
      style={cropStyle(src, crop)}
    />
  );
}

export function ProfileAvatar({ seed, initial, className }: { seed: string; initial: string; className?: string }) {
  const { photo } = useProfilePhoto(seed);
  if (!photo) return <ShardAvatar seed={seed} initial={initial} className={className} />;
  return <CroppedPhoto src={profilePhotoUrl(photo)} crop={photo.crop} className={className} />;
}
