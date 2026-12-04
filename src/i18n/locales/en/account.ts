import type { Messages } from "../tr";

export const account: Messages["account"] = {
  title: "Account",
  description: "This user's details, password and session.",
  localData: "This user's data is stored on this device, in its own database.",
  info: {
    title: "Details",
    birthDate: "Date of birth",
    birthPlaceholder: "Pick your date of birth",
    birthEditHint: "Sets when your memories begin. It can't be later than your earliest memory.",
    birthHint: "The day your memories begin. You can change it here.",
    notSet: "Not set",
    created: "Created",
    lastSignIn: "Last signed in",
    userId: "User ID",
  },
  password: {
    title: "Password",
    description: "Used to sign in to this user, delete it and unlock its API keys.",
    label: "Sign-in password",
    updated: "Updated",
    notStored: "Your password is never stored. It only unlocks this user.",
    change: "Change password",
    current: "Current password",
    next: "New password",
    submit: "Update password",
  },
  session: {
    title: "Session",
    description: "When you sign out, your data stays on this device. Select the user again to pick up where you left off.",
    signOut: "Sign out",
  },
  danger: {
    title: "Danger zone",
    description:
      "Deleting this user permanently removes all recordings, transcripts, memories, writings, photos, chats, the voice and face clones and API keys from this computer. This can't be undone.",
    deleteUser: "Delete user",
  },
};
