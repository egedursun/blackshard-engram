export const CATEGORIES = ["voice", "footsteps", "water", "machines", "robots", "ambience", "life"] as const;

export type Category = (typeof CATEGORIES)[number];

export const MIX_KEY = "engram-world-audio";

export const MIX = {
  master: 0.6,
  category: 0.8,
  step: 0.05,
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
};

export const VOICE = {
  anchor: "agent",
  floor: 0.35,
  cutoff: 1800,
};

export const FOCUS = {
  out: 0.35,
  in: 0.8,
};

export const RECEIVED = {
  freshMs: 30_000,
};
