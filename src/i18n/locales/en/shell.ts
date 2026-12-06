import type { Messages } from "../tr";

export const shell: Messages["shell"] = {
  nav: {
    overview: "Overview",
    chat: "Chat",
    automation: "Tasks",
    questions: "Questions",
    memories: "Memories",
    experiences: "Experiences",
    writings: "Writings",
    gallery: "Gallery",
    voice: "Voice",
    face: "Face",
    account: "Account",
  },
  engram: {
    label: "Engram",
    hint: "These pages make up your Engram: your digital clone knows you from what's here, and the more you fill them, the more it's like you. Click to see its brain.",
    filled: (p: string) => `${p} full`,
  },
  navLabel: "Main navigation",
  whatIs: "What is BlackShard?",
  lockedWhileRecording: "You can't switch pages while recording",
  jobs: {
    synthesis: "Generating speech in the background",
    face: "Creating your face clone in the background",
    failed: "A background task didn't finish; open the page for details",
  },
  account: "Account",
  loadFailedTitle: "Couldn't load your data",
  loadFailed: "Your data couldn't be loaded.",
  crash: {
    title: "Something went wrong",
    body: "This screen ran into an unexpected error. Your data is safe and nothing was lost.",
    retry: "Try again",
    reload: "Reload app",
    details: "Technical details",
  },
};
