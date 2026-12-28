export const CATEGORIES = ["voice", "footsteps", "water", "machines", "robots", "ambience", "life", "music", "ambient_music"] as const;

export type Category = (typeof CATEGORIES)[number];

export const MUSIC_CATEGORIES: readonly Category[] = ["music", "ambient_music"];

export const MIX_KEY = "engram-world-audio";

export const MUSIC_KEY = "engram-world-music";

export const MIX = {
  master: 0.6,
  category: 0.8,
  step: 0.05,
  start: { ambient_music: 0.3 } as Partial<Record<Category, number>>,
};

export const MUSIC_PREFS = {
  ambient: true,
  background: true,
};

export const HEARING = {
  ref: 4,
  rolloff: 1,
  nearWidth: 14,
  liftPerWidth: 0.5,
  panSpan: 8,
  panMax: 0.6,
  smooth: 0.08,
};

export const OCCLUSION = {
  gain: 0.5,
  cutoff: 800,
  open: 20000,
  walled: 0.25,
};

export const REACH = {
  fadeFrom: 0.5,
  wake: 1,
  sleep: 1.15,
};

export const VOICE = {
  anchor: "agent",
  floor: 0.35,
  cutoff: 1800,
};

export const FOCUS = {
  out: 0.35,
  in: 0.8,
  floor: 0.0001,
};

export const RESUME = {
  retryMs: 500,
  rebuildMs: 3_000,
  checkMs: 1_000,
  deviceMs: 400,
  awayMs: 20_000,
  latencyJump: 0.01,
};

export const TAP = {
  size: 2048,
  silent: -200,
  none: -300,
  heard: -90,
  zero: 1e-6,
  open: 0.5,
  minLevel: 0.01,
  silentChecks: 5,
};

export const SHELL = {
  command: "screen_audio",
  audiblePeak: 0.001,
  everyMs: 2_000,
};

export const REPORT = {
  route: "/api/audio-state",
  quietMs: 1_000,
  levelMs: 5_000,
  burst: 5,
};

export const RECEIVED = {
  freshMs: 30_000,
};

export const MEDIA = {
  resumes: 2,
  networkError: 2,
};

export const PACK = {
  route: "/music/state",
  pollMs: 2_000,
};
