import { plural } from "@/i18n/runtime";

import type { Messages } from "../tr";

const num = (n: number) => plural(n, { one: "#", other: "#" });

export const overview: Messages["overview"] = {
  page: {
    title: "Overview",
    description:
      "Your clone's brain, your answers, memories, experiences, writings, photos, memory index, chats, and voice and face clones at a glance. Click anything to go straight to it.",
  },
  recorded: "questions recorded",
  stats: {
    audio: "Total audio",
    words: "Words",
    wordsInWritings: (n: number) => `${num(n)} in writings`,
    memories: "Memories",
    oldest: (year: string) => `oldest from ${year}`,
    none: "none yet",
    writings: "Writings",
    categories: (n: number) => `in ${plural(n, { one: "# category", other: "# categories" })}`,
    photos: "Photos",
    photoMemories: (n: number) => plural(n, { one: "# photo memory", other: "# photo memories" }),
    voice: "Voice clone",
    ready: "Ready",
    missing: "None",
    clips: (n: number) => plural(n, { one: "# clip", other: "# clips" }),
    noModel: "model not downloaded",
    noSample: "no voice sample",
  },
  map: {
    title: "Map",
    description: "Each square is a question, colored by its status. Click a square to open that question.",
  },
  timeline: {
    title: "Memory timeline",
    description: "How many memories you've recorded for each year, from the year you were born to today.",
    link: "Memories",
    empty: "No memories yet. On the Memories page, record any day from the day you were born until today.",
    listLabel: "Memories per year",
    yearEmpty: (year: number) => `${year} · no memories`,
    yearCount: (year: number, n: number) => `${year} · ${plural(n, { one: "# memory", other: "# memories" })}`,
    yearEmptyLabel: (year: number) => `${year}, no memories`,
    yearCountLabel: (year: number, n: number) =>
      `${year}, ${plural(n, { one: "# memory", other: "# memories" })}. Go to the latest one`,
    caption: (covered: number, total: number) =>
      `You have memories in ${num(covered)} of ${plural(total, { one: "# year", other: "# years" })}. Green shows memories with text; yellow, those with audio only. Click a year to open its latest memory.`,
  },
  writings: {
    title: "Writings",
    description: "How they break down by category, and the latest updates.",
    all: "View all",
    empty: "No writings yet. Add your poems, messages, letters or notes.",
    distribution: "Writings by category",
    untitled: "Untitled",
    words: (n: number) => plural(n, { one: "# word", other: "# words" }),
  },
  gallery: {
    title: "Gallery",
    description: "Your latest photos and photo memories. Click a photo to open what it's attached to.",
    link: "Gallery",
    empty: "No photos yet. Add photo memories in the Gallery, or attach photos to your answers, memories and writings.",
  },
  photoKinds: {
    standalone: "Photo memory",
    answer: "Answer",
    memory: "Memory",
    writing: "Writing",
    experience: "Experience",
  },
  parts: {
    title: "Progress by part",
    description: "The share of recorded questions in each part. Click a part to get started.",
  },
  recent: {
    title: "Recent entries",
    description: "Answers, memories and writings, most recently updated first.",
    empty: "Nothing recorded yet. Start on the Questions or Memories page.",
    textOnly: "Text only",
    noText: "No text yet",
    memory: "Memory",
    writing: "Writing",
  },
  voice: {
    title: "Voice clone",
    ready: "Your clone is ready. You can hear anything you write in your own voice.",
    noModel: "The voice cloning model isn't downloaded yet.",
    noSample: "The model is ready; your clone needs a voice sample.",
    lastClip: (n: number) => `Latest clip · ${plural(n, { one: "# clip", other: "# clips" })} in total`,
    emptyReady: "No clips yet. Type some text and generate speech.",
    emptyModel: "Download the model and record a voice sample to create your clone.",
    emptySample: "Create your clone by reading a passage aloud or picking one of your recordings.",
  },
  face: {
    title: "Face clone",
    ready: "Your 3D face is ready. You can make it speak with your voice clone.",
    engineReady: "The face engine is ready. Create your clone from a single photo.",
    noEngine: "The face engine isn't set up yet.",
    alt: "Photo of your face clone",
    created: (date: string, camera: boolean) =>
      camera ? `Created on ${date} from a photo taken with your camera.` : `Created on ${date} from an uploaded photo.`,
    hintReady: "Follow the guide to take a photo with your camera, or upload one. Your clone is ready in about a minute.",
    hintNoEngine: "Once you download and set up the models, you can create your 3D face from a photo.",
  },
  speed: {
    title: "Transcription speed",
    description: "How many times faster than real time your recordings are transcribed.",
    average: "Average",
  },
  model: {
    title: "Speech recognition model required",
    body: (mb: number) =>
      `To transcribe your recordings on this computer, the Whisper large-v3-turbo model (${num(mb)} MB) is downloaded once. Your recordings never leave your computer, and you can keep working on other pages while it downloads.`,
    speed: (value: string) => `${value}/s`,
    downloading: "Downloading",
    connecting: "Connecting…",
    resume: "Resume download",
    download: "Download model",
  },
  memoryIndex: {
    title: "Memory index",
    upToDate: "Up to date",
    descriptionReady: "Your writing and photos are indexed so your digital clone can search and read them while you chat.",
    descriptionSetup: "It's set up once, then runs on its own in the background.",
    tiles: {
      answers: "Answers",
      memories: "Memories",
      experiences: "Experiences",
      writings: "Writings",
      photos: "Photos",
    },
    awaitingAnalysis: "awaiting analysis",
    analyzed: (n: number) => `${num(n)} analyzed`,
    photoStopped: (error: string) => `Photo analysis stopped: ${error} It will retry in the background.`,
    summary: (chunks: number, tokens: number) =>
      `${plural(chunks, { one: "# text chunk", other: "# text chunks" })} · ${plural(tokens, { one: "# token", other: "# tokens" })}`,
    synced: (when: string) => `synced ${when}`,
    queued: "Your entries are queued for their first indexing.",
    failedRecords: (n: number) =>
      `${plural(n, { one: "# entry", other: "# entries" })} couldn't be indexed. They'll be retried on the next sync.`,
    indicatorLabel: (summary: string) => `${summary}. See details on the Overview page.`,
    indicatorFailed: "Go to Overview for details and to try again.",
  },
};
