import { useEffect, useSyncExternalStore, type CSSProperties } from "react";

import { api, fileUrl, type PhotoCrop, type ProfilePhoto, type ProfilePhotoCard } from "@/lib/api";
import { isPreview } from "@/lib/preview-flag";

interface State {
  profileId: string | null;
  photo: ProfilePhoto | null;
  loaded: boolean;
}

let state: State = { profileId: null, photo: null, loaded: false };
let stale = true;
let loading: string | null = null;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) stale = true;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function load(profileId: string) {
  if (loading === profileId) return;
  if (!stale && state.profileId === profileId && state.loaded) return;
  stale = false;
  loading = profileId;
  if (state.profileId !== profileId) set({ profileId, photo: null, loaded: false });
  const finish = (photo: ProfilePhoto | null) => {
    if (loading !== profileId) return;
    loading = null;
    set({ profileId, photo, loaded: true });
  };
  api.getProfilePhoto().then(finish, () => finish(null));
}

export function useProfilePhoto(profileId: string): { photo: ProfilePhoto | null; loaded: boolean } {
  const current = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    load(profileId);
  }, [profileId]);
  return current.profileId === profileId ? current : { photo: null, loaded: false };
}

const cards = new Map<string, Promise<ProfilePhotoCard | null>>();

export function profileCard(profileId: string): Promise<ProfilePhotoCard | null> {
  let pending = cards.get(profileId);
  if (!pending) {
    pending = api.profilePhotoCard(profileId).catch(() => {
      if (cards.get(profileId) === pending) cards.delete(profileId);
      return null;
    });
    cards.set(profileId, pending);
  }
  return pending;
}

export function storeProfilePhoto(profileId: string, photo: ProfilePhoto | null) {
  cards.delete(profileId);
  loading = null;
  stale = false;
  set({ profileId, photo, loaded: true });
}

export function profilePhotoUrl(photo: ProfilePhoto): string {
  return isPreview ? photo.path : `${fileUrl(photo.path)}?v=${photo.updatedAt}`;
}

export function cropStyle(src: string, crop: PhotoCrop): CSSProperties {
  const offset = (start: number, size: number) => (size >= 1 ? 0 : (start / (1 - size)) * 100);
  return {
    backgroundImage: `url("${src}")`,
    backgroundSize: `${100 / crop.width}% ${100 / crop.height}%`,
    backgroundPosition: `${offset(crop.x, crop.width)}% ${offset(crop.y, crop.height)}%`,
    backgroundRepeat: "no-repeat",
  };
}

export function defaultCrop(width: number, height: number): PhotoCrop {
  const side = Math.min(width, height);
  return { x: (width - side) / 2 / width, y: 0, width: side / width, height: side / height };
}
