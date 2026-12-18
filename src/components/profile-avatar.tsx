import { useEffect, useState } from "react";
import { fileUrl, type PhotoCrop, type ProfilePhotoCard } from "@/lib/api";
import { isPreview } from "@/lib/preview-flag";
import { cropStyle, profileCard, profilePhotoUrl, useProfilePhoto } from "@/lib/profile-photo";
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
  const src = photo ? profilePhotoUrl(photo) : null;
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    const probe = new Image();
    probe.onerror = () => live && setFailed(src);
    probe.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  if (!photo || !src || failed === src) return <ShardAvatar seed={seed} initial={initial} className={className} />;
  return <CroppedPhoto src={src} crop={photo.crop} className={className} />;
}

export function ProfileCardAvatar({ profileId, initial, className }: { profileId: string; initial: string; className?: string }) {
  const [card, setCard] = useState<ProfilePhotoCard | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void profileCard(profileId).then((found) => live && setCard(found));
    return () => {
      live = false;
    };
  }, [profileId]);
  const src = card ? (isPreview ? card.path : `${fileUrl(card.path)}?v=${card.updatedAt}`) : null;
  useEffect(() => {
    if (!src) return;
    setFailed(false);
    const probe = new Image();
    probe.onerror = () => setFailed(true);
    probe.src = src;
  }, [src]);
  if (!card || !src || failed) return <ShardAvatar seed={profileId} initial={initial} className={className} />;
  return <CroppedPhoto src={src} crop={card.crop} className={className} />;
}
