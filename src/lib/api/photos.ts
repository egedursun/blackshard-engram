import { blobBytes, call, upload } from "./core";

export type PhotoOwnerKind = "answer" | "memory" | "writing" | "standalone" | "experience" | "person" | "anecdote";

export interface PhotoOwner {
  kind: PhotoOwnerKind;
  key: string;
}

export interface Photo {
  id: string;
  ownerKind: PhotoOwnerKind;
  ownerKey: string;
  questionId: string;
  caption: string | null;
  path: string;
  mime: string;
  byteSize: number;
  position: number;
  createdAt: number;
  updatedAt: number;
  takenOn: string | null;
}

function memoryHeaders(details: { caption: string | null; takenOn: string | null }): Record<string, string> {
  const headers: Record<string, string> = { "x-owner-kind": "standalone" };
  if (details.caption) headers["x-caption"] = encodeURIComponent(details.caption);
  if (details.takenOn) headers["x-taken-on"] = details.takenOn;
  return headers;
}

export const photoApi = {
  listPhotos: () => call<Photo[]>("list_photos"),
  savePhoto: (owner: PhotoOwner, file: Blob) =>
    upload<Photo>("save_photo", () => blobBytes(file), { headers: { "x-owner-kind": owner.kind, "x-owner-key": owner.key }, preview: { owner } }),
  addPhotoMemory: (file: Blob, details: { caption: string | null; takenOn: string | null }) =>
    upload<Photo>("save_photo", () => blobBytes(file), { headers: memoryHeaders(details), preview: { owner: { kind: "standalone", key: "" }, ...details } }),
  updatePhotoDate: (photoId: string, takenOn: string | null) => call<Photo>("update_photo_date", { photoId, takenOn }),
  updatePhotoCaption: (photoId: string, caption: string | null) => call<Photo>("update_photo_caption", { photoId, caption }),
  deletePhoto: (photoId: string) => call<void>("delete_photo", { photoId }),
};
