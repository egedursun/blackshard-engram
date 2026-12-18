import { call } from "./core";
import { onPhone, pickAndStage } from "./phone-files";
import type { Photo } from "./photos";

export type MediaKind = "video" | "audio";
export type MediaOwnerKind = "answer" | "memory" | "anecdote" | "writing" | "experience" | "standalone";

export interface MediaItem {
  id: string;
  kind: MediaKind;
  ownerKind: MediaOwnerKind;
  ownerKey: string;
  path: string;
  originalName: string;
  mime: string;
  byteSize: number;
  caption: string | null;
  position: number;
  takenOn: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface RejectedFile {
  name: string;
  reason: string;
}

export interface AttachmentsAdded {
  photos: Photo[];
  media: MediaItem[];
  rejected: RejectedFile[];
}

export interface MediaCandidate {
  index: number;
  name: string;
  kind: MediaKind | null;
  byteSize: number;
  error: string | null;
}

export interface MediaPicked {
  token: string;
  candidates: MediaCandidate[];
}

export interface StandaloneMediaItem {
  index: number;
  caption: string | null;
  takenOn: string | null;
}

export const mediaApi = {
  listMedia: () => call<MediaItem[]>("media_list"),
  addAttachments: (ownerKind: Exclude<MediaOwnerKind, "standalone">, ownerKey: string) => call<AttachmentsAdded>("attachments_add", { ownerKind, ownerKey }),
  pickMedia: async (kind: "video" | "audio") => {
    if (!onPhone()) return call<MediaPicked | null>("media_pick", { kind });
    const paths = await pickAndStage({ multiple: true, accept: kind === "video" ? "video/*" : "audio/*" });
    return paths.length === 0 ? null : call<MediaPicked | null>("media_pick_paths", { kind, paths });
  },
  addStandaloneMedia: (token: string, items: StandaloneMediaItem[]) => call<AttachmentsAdded>("media_add_standalone", { token, items }),
  updateMediaCaption: (mediaId: string, caption: string | null) => call<MediaItem>("media_update_caption", { mediaId, caption }),
  updateMediaDate: (mediaId: string, takenOn: string | null) => call<MediaItem>("media_update_date", { mediaId, takenOn }),
  deleteMedia: (mediaId: string) => call<void>("media_delete", { mediaId }),
};
