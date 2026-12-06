import { ImagePlus, Loader2, UserRound } from "lucide-react";

import { profilePhotoUrl, useProfilePhoto } from "@/lib/profile-photo";
import { t } from "@/i18n";
import { assess, Checks } from "@/components/face-photo-checks";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { CreateRow } from "./create-row";

export function ProfileSource({ profileId, ready, onCreate, onOpenAccount }: { profileId: string; ready: boolean; onCreate: () => void; onOpenAccount: () => void }) {
  const copy = t.face.capture.profileSource;
  const { photo, loaded } = useProfilePhoto(profileId);

  if (!loaded)
    return (
      <div className="grid place-items-center rounded-2xl px-6 py-12 ring-1 ring-inset ring-border/70">
        <Loader2 className="size-6 animate-spin text-brand-cyan" />
      </div>
    );

  if (!photo)
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border/80 px-6 py-12 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <UserRound className="size-6" />
        </span>
        <Text variant="body" className="font-medium text-foreground">
          {copy.emptyTitle}
        </Text>
        <Text variant="small" className="max-w-md">
          {copy.emptyBody}
        </Text>
        <Button variant="outline" onClick={onOpenAccount}>
          <ImagePlus /> {copy.add}
        </Button>
      </div>
    );

  const checks = photo.quality ? assess(photo.quality) : [];
  const bad = checks.some((c) => c.level === "bad");
  return (
    <div className="space-y-6">
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black/40 ring-1 ring-inset ring-border/70">
          <img src={profilePhotoUrl(photo)} alt={copy.alt} className="size-full object-contain" />
        </div>
        <div className="space-y-3">
          <Text variant="body" className="font-medium text-foreground">
            {copy.title}
          </Text>
          <Text variant="small">{copy.body}</Text>
          {checks.length > 0 && <Checks items={checks} />}
          {bad && (
            <Text variant="caption" className="text-warning">
              {t.face.capture.badWarning}
            </Text>
          )}
          <Text variant="caption" className="tabular-nums">
            {copy.meta(photo.width, photo.height)}
          </Text>
        </div>
      </div>
      <CreateRow key={photo.updatedAt} disabled={!ready} onCreate={onCreate} />
    </div>
  );
}
