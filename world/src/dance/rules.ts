export const DANCE = {
  room: "dans",
  mark: "dance_mark",
  barre: "ballet_barre",
  sound: "studio_sound",
  bench: "studio_bench",
  mirror: "ayna duvari",
  dance: "dance",
  practice: "dance_practice",
  robot: "dance.robot",
  bands: [78, 90, 104, 120, 136] as const,
  fold: [72, 144] as const,
  slack: 0.08,
  fallback: 104,
  phrase: 64,
  block: 8,
  barreSet: 32,
  song: 1.2,
  settle: 1.6,
  centreWalk: 4.0,
  ready: 0.4,
  barreBy: 70.0,
  lead: 2,
  tail: 1.0,
  ramp: 2,
  exit: 1.2,
};

export const DANCE_KINDS: readonly string[] = [DANCE.dance, DANCE.practice];

export function isDance(kind: string | null | undefined): boolean {
  return !!kind && DANCE_KINDS.includes(kind);
}
