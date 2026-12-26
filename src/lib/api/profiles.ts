import { call, subscribe } from "./core";

export interface Profile {
  id: string;
  displayName: string;
  createdAt: number;
  lastSignedInAt: number | null;
  birthDate: string | null;
  passwordChangeRequired: boolean;
  language: string;
  gender: Gender;
}

export interface ProfileRuntime {
  id: string;
  open: boolean;
  unseen: number;
  worldWaiting: boolean;
}

export type Gender = "male" | "female" | "other";
export const GENDERS: Gender[] = ["male", "female", "other"];

export const profileApi = {
  startupStatus: () => call<{ newerData: boolean }>("startup_status"),
  listProfiles: () => call<Profile[]>("list_profiles"),
  createProfile: (name: string, birthDate: string, gender: Gender, password: string, language: string) => call<Profile>("create_profile", { name, birthDate, gender, password, language }),
  setUiLanguage: (language: string) => call<void>("set_ui_language", { language }),
  setProfileLanguage: (language: string) => call<Profile>("set_profile_language", { language }),
  updateBirthDate: (date: string) => call<Profile>("update_birth_date", { date }),
  updateGender: (gender: Gender) => call<Profile>("update_gender", { gender }),
  updateName: (name: string) => call<Profile>("update_name", { name }),
  signIn: (profileId: string, password: string) => call<Profile>("sign_in", { profileId, password }),
  changePassword: (current: string, next: string) => call<Profile>("change_password", { current, next }),
  signOut: () => call<void>("sign_out"),
  lockProfile: () => call<void>("lock_profile"),
  quitApp: () => call<void>("quit_app"),
  quitNow: () => call<void>("quit_now"),
  profileRuntimes: () => call<ProfileRuntime[]>("profile_runtimes"),
  onProfilesChanged: (handler: () => void) => subscribe<null>("profiles://changed", () => handler()),
  deleteProfile: (profileId: string, password: string) => call<void>("delete_profile", { profileId, password }),
  activeProfile: () => call<Profile | null>("active_profile"),
  onSignedIn: (handler: (profile: Profile) => void) => subscribe<Profile>("account://signed-in", handler),
};
