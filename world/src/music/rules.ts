export const MUSIC_RULES = {
  genres: ["pop", "rock", "metal", "punk", "jazz", "blues", "soul", "funk", "disco", "rnb", "hiphop", "electronic", "house", "lofi", "ambient", "classical", "country", "folk", "reggae", "latin"],
  perGenre: [6, 10] as const,
  ambient: [30, 45] as const,
  totalBytes: [300_000_000, 500_000_000] as const,
  lufs: -18,
  lufsSlack: 1.5,
  shortest: 90,
  licence: /^(CC0 1\.0|PDM 1\.0|CC BY [234]\.0( [A-Z]{2})?)$/,
  hosts: ["freemusicarchive.org", "incompetech.com", "commons.wikimedia.org", "audionautix.com", "opengameart.org"],
};

export const AMBIENT = {
  parts: ["morning", "noon", "evening", "night"] as const,
  minPool: 10,
  recent: 8,
  tickMs: 500,
  firstMs: 4_000,
  gapMs: [20_000, 60_000] as const,
  fadeInSeconds: 4,
  fadeOutSeconds: 3,
  duckSeconds: 1.2,
  duck: 0.25,
  releaseMs: 250,
};

export const PLAYER = {
  item: "music_player",
  record: "record_shelf",
  jukebox: "jukebox",
  needle: 3.6,
  activity: "listen_music",
  trackKey: "track",
  fadeInSeconds: 1.5,
  fadeOutSeconds: 2.5,
  releaseMs: 250,
  busy: ["thinking", "talking", "approval"] as const,
  busyGroup: "tool",
};
