import type { Messages } from "../tr";

export const shell: Messages["shell"] = {
  nav: {
    overview: "Overview",
    chat: "Chat",
    questions: "Questions",
    memories: "Memories",
    experiences: "Experiences",
    writings: "Writings",
    gallery: "Gallery",
    voice: "Voice",
    face: "Face",
    account: "Account",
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
