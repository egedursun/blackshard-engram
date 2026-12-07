import { createContext, useContext, type ReactNode } from "react";

import type { MediaItem } from "@/lib/api";

export interface MediaStore {
  media: MediaItem[];
  add: (items: MediaItem[]) => void;
  update: (item: MediaItem) => void;
  remove: (id: string) => void;
  removeOwner: (ownerKind: MediaItem["ownerKind"], ownerKey: string) => void;
}

const MediaContext = createContext<MediaStore>({ media: [], add: () => undefined, update: () => undefined, remove: () => undefined, removeOwner: () => undefined });

export function MediaProvider({ value, children }: { value: MediaStore; children: ReactNode }) {
  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
}

export function useMedia(): MediaStore {
  return useContext(MediaContext);
}

export function mediaOf(media: MediaItem[], ownerKind: MediaItem["ownerKind"], ownerKey: string): MediaItem[] {
  return media.filter((m) => m.ownerKind === ownerKind && m.ownerKey === ownerKey).sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
}
