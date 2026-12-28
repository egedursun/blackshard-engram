import type { KaraokeView } from "../protocol/KaraokeView";

const LINES: [string, string][] = [
  ["Verse 1", "İstasyonda gece, ışıklar yanıyor"],
  ["Verse 1", "Camın ardında dünya yavaşça dönüyor"],
  ["Verse 1", "Robotlar locada, ritmi tutuyor"],
  ["Chorus", "Bu şarkı benim, sesim yıldızlara uçuyor"],
  ["Chorus", "Mikrofon elimde, kalbim sahnede duruyor"],
  ["Verse 2", "Disko küpü dönüyor, renkler dökülüyor"],
  ["Verse 2", "Her satır ekranda bir bir yanıyor"],
  ["Chorus", "Bu şarkı benim, sesim yıldızlara uçuyor"],
];

export const DEMO_SONG: KaraokeView = {
  song_id: "demo",
  title: "Yıldız Tozu",
  recorded: true,
  duration_ms: 56_000,
  bpm: 96,
  lead_ms: 9_000,
  estimated: false,
  lines: LINES.map(([section, text], i) => ({ at_ms: 2_000 + i * 6_500, end_ms: 2_000 + i * 6_500 + 5_600, text, section })),
};
