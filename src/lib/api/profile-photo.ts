import { call, upload } from "./core";

export interface PhotoCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PhotoQuality {
  brightness: number;
  contrast: number;
  sharpness: number;
}

export interface ProfilePhoto {
  path: string;
  width: number;
  height: number;
  crop: PhotoCrop;
  quality: PhotoQuality | null;
  source: "camera" | "upload";
  updatedAt: number;
}

export interface NewProfilePhoto {
  bytes: Uint8Array;
  url: string;
  crop: PhotoCrop;
  quality: PhotoQuality;
  source: "camera" | "upload";
}

export interface ProfilePhotoCard {
  path: string;
  crop: PhotoCrop;
  updatedAt: number;
}

export const profilePhotoApi = {
  profilePhotoCard: (profileId: string) => call<ProfilePhotoCard | null>("profile_photo_card", { profileId }),
  getProfilePhoto: () => call<ProfilePhoto | null>("get_profile_photo"),
  saveProfilePhoto: (photo: NewProfilePhoto) =>
    upload<ProfilePhoto>("save_profile_photo", () => photo.bytes, {
      headers: { "x-crop": JSON.stringify(photo.crop), "x-quality": JSON.stringify(photo.quality), "x-source": photo.source },
      preview: { url: photo.url, crop: photo.crop, quality: photo.quality, source: photo.source },
    }),
  setProfilePhotoCrop: (crop: PhotoCrop) => call<ProfilePhoto>("set_profile_photo_crop", { crop }),
  deleteProfilePhoto: () => call<void>("delete_profile_photo"),
};
