export const BRAIN_META = {
  nv: 47616,
  nf: 95160,
  nfShell: 66960,
  ncat: 22,
  dens: 627.69,
  areas: [132.994, 61.755, 113.476, 18.75, 72.036, 35.482, 129.787, 105.471, 173.27, 102.692, 128.914, 125.17, 67.075, 106.939, 40.881, 293.136, 89.051, 68.085, 31.061, 31.728, 27.485, 43.01],
} as const;

export type RegionKey =
  | "experiences"
  | "memories"
  | "writings"
  | "voice"
  | "face"
  | "body"
  | "dna"
  | "photos"
  | "videos"
  | "audio"
  | "people"
  | "C01"
  | "C02"
  | "C03"
  | "C04"
  | "C05"
  | "C06"
  | "C07"
  | "C08"
  | "C09"
  | "C10"
  | "C11";

export interface Region {
  key: RegionKey;
  group: "life" | "questions";
  color: string;
  cats: number[];
  units: number;
}

export const REGIONS: Region[] = [
  { key: "experiences", group: "life", color: "#ffa53d", cats: [1], units: 1000 },
  { key: "memories", group: "life", color: "#a78bfa", cats: [2], units: 1000 },
  { key: "writings", group: "life", color: "#4ade80", cats: [3], units: 1000 },
  { key: "voice", group: "life", color: "#ffe066", cats: [4], units: 1 },
  { key: "face", group: "life", color: "#f472b6", cats: [5], units: 1 },
  { key: "body", group: "life", color: "#2dd4bf", cats: [6], units: 1 },
  { key: "dna", group: "life", color: "#e11d48", cats: [22], units: 1 },
  { key: "photos", group: "life", color: "#4f7cff", cats: [7], units: 1000 },
  { key: "videos", group: "life", color: "#ffd60a", cats: [20], units: 1000 },
  { key: "audio", group: "life", color: "#7c4dff", cats: [21], units: 1000 },
  { key: "people", group: "life", color: "#64e949", cats: [19], units: 1000 },
  { key: "C01", group: "questions", color: "#d9b38c", cats: [8], units: 187 },
  { key: "C02", group: "questions", color: "#ef4444", cats: [9], units: 189 },
  { key: "C03", group: "questions", color: "#38bdf8", cats: [10], units: 151 },
  { key: "C04", group: "questions", color: "#a3e635", cats: [11], units: 211 },
  { key: "C05", group: "questions", color: "#e879f9", cats: [12], units: 172 },
  { key: "C06", group: "questions", color: "#ff7a59", cats: [13], units: 199 },
  { key: "C07", group: "questions", color: "#fbbf24", cats: [14], units: 170 },
  { key: "C08", group: "questions", color: "#fff7ed", cats: [15], units: 177 },
  { key: "C09", group: "questions", color: "#99f6e4", cats: [16], units: 183 },
  { key: "C10", group: "questions", color: "#818cf8", cats: [17], units: 142 },
  { key: "C11", group: "questions", color: "#f9a8d4", cats: [18], units: 187 },
];

export const CAT_COLORS: string[] = (() => {
  const out: string[] = new Array(BRAIN_META.ncat + 1).fill("#b4b8cc");
  for (const r of REGIONS) for (const c of r.cats) out[c] = r.color;
  return out;
})();

export const CAT_UNITS: number[] = (() => {
  const out: number[] = new Array(BRAIN_META.ncat + 1).fill(1);
  for (const r of REGIONS) for (const c of r.cats) out[c] = r.units;
  return out;
})();

export const REPLAY_ORDER: number[][] = [...REGIONS.filter((r) => r.group === "questions"), ...REGIONS.filter((r) => r.group === "life")].map((r) => r.cats);

export const CAT_POINTS: number[] = [0, ...BRAIN_META.areas.map((a) => Math.round(a * BRAIN_META.dens))];

export const REGION_POINTS: Record<RegionKey, number> = Object.fromEntries(REGIONS.map((r) => [r.key, r.cats.reduce((s, c) => s + CAT_POINTS[c], 0)])) as Record<RegionKey, number>;

export const TOTAL_POINTS = REGIONS.reduce((s, r) => s + REGION_POINTS[r.key], 0);

export const LIFE_CAPS = {
  experienceWords: 10_000_000,
  writingWords: 2_000_000,
  memories: 5_000,
  photos: 5_000,
  videos: 30,
  audio: 100,
  people: 200,
  anecdotes: 200,
};
