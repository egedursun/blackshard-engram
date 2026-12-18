import type { Messages } from "../tr";
import { plural } from "@/i18n/runtime";

export const profiles: Messages["profiles"] = {
  steps: {
    tell: { title: "Tell", body: "Your voice, your face, your memories, your experiences and what you've written." },
    shape: { title: "Take shape", body: "Your consciousness fills in region by region, and your clone comes to know you." },
    live: { title: "Live on", body: "Your engram is yours, and it lives on for generations." },
  },
  aboutLink: "What is BlackShard? Its philosophy, guide and FAQ",
  users: {
    title: "Users",
    description: "Each user opens their own database.",
    emptyTitle: "No users yet",
    emptyBody: "Create your first user below.",
    born: (date: string) => `Born ${date}`,
    lastSignIn: (date: string) => `Last signed in ${date}`,
    created: (date: string) => `Created ${date}`,
    passwordRenew: "Password reset needed",
    deleteUser: (name: string) => `Delete ${name}`,
    running: "Open in the background",
    locked: "Locked",
    unseen: (n: number) => `${n} new notification${n === 1 ? "" : "s"}`,
  },
  importCard: {
    title: "Coming from another computer?",
    body: "Import your engram and the user arrives with all of their data.",
    action: "Import engram",
  },
  create: {
    title: "New user",
    description:
      "A name, date of birth, gender and password are required. Your date of birth sets the day your memories begin. The password protects sign-in to this user and its API keys.",
    name: "Name",
    namePlaceholder: "e.g. Alex",
    birthDate: "Date of birth",
    birthPlaceholder: "Pick a date",
    gender: "Gender",
    note: "If you forget your password, you won't be able to sign in to this user again, so keep it somewhere safe. You can change your date of birth, gender and password later on the Account page.",
    submit: "Create and sign in",
  },
  signIn: {
    prompt: "Enter your password to continue.",
    password: "Password",
    unlocking: "Unlocking…",
    submit: "Sign in",
    renewTitle: "Set your own password",
    renewBody: (name: string) => `${name} is protected by a temporary password. Before you continue, choose a password only you know.`,
    newPassword: "New password",
    notStored: "Your password is never stored. It only unlocks your data.",
    saveAndContinue: "Save and continue",
  },
  newerData: {
    title: "Update BlackShard",
    body: "The users on this computer were saved by a newer version of BlackShard. This version could damage their data by opening it, so it opens none of them.",
    hint: "Install the latest BlackShard and open it again; your data is untouched.",
    quit: "Quit",
  },
  remove: {
    title: (name: string) => `Permanently delete ${name}?`,
    body: "Recordings, transcripts, memories, writings, photos, chats, the voice and face clones and API keys will be deleted from this computer. This can't be undone.",
    passwordLabel: (name: string) => `Enter ${name}'s password to confirm`,
    passwordHint: "Only this user's own password can confirm the deletion.",
    countdown: (seconds: number) => `The delete button unlocks in ${plural(seconds, { one: "# second", other: "# seconds" })}. Take a moment to be sure.`,
    ready: "The delete button is now active.",
    submit: "Delete permanently",
    submitCountdown: (seconds: number) => `Delete permanently (${seconds}s)`,
  },
};
