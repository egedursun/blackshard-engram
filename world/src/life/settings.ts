import type { NeedMinutes, PersonSettings, SettingsPatch } from "../protocol";

export type Tone = "ok" | "mid" | "low";

export function band(value: number): Tone {
  if (value < 25) return "low";
  if (value < 50) return "mid";
  return "ok";
}

export function lifePatch(before: PersonSettings, minutes: Record<string, number>, forced: number, leisure: boolean, gapMin: number, gapMax: number): SettingsPatch {
  const changed: NeedMinutes[] = before.needs.filter((n) => minutes[n.need] !== undefined && minutes[n.need] !== n.minutes).map((n) => ({ need: n.need, minutes: minutes[n.need] }));
  const patch: SettingsPatch = {};
  if (changed.length) patch.need_minutes = changed;
  if (forced !== before.forced_below) patch.forced_below = forced;
  if (leisure !== before.leisure) patch.leisure = leisure;
  if (gapMin !== before.leisure_gap_min) patch.leisure_gap_min = gapMin;
  if (gapMax !== before.leisure_gap_max) patch.leisure_gap_max = gapMax;
  return patch;
}

export const NEED_STEPS: readonly (readonly [number, number])[] = [
  [120, 10],
  [1440, 30],
  [Number.POSITIVE_INFINITY, 60],
];

function stepAt(minutes: number): number {
  return NEED_STEPS.find(([edge]) => minutes < edge)![1];
}

export function needStep(minutes: number, direction: 1 | -1): number {
  if (direction === 1) {
    const size = stepAt(minutes);
    return Math.floor(minutes / size) * size + size;
  }
  const size = stepAt(minutes - 1);
  return Math.ceil(minutes / size) * size - size;
}

export function shortDuration(minutes: number, words: { day: string; hour: string; minute: string }): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = Math.round(minutes % 60);
  const parts = [days ? `${days} ${words.day}` : "", hours ? `${hours} ${words.hour}` : "", rest ? `${rest} ${words.minute}` : ""].filter(Boolean);
  return parts.slice(0, 2).join(" ") || `0 ${words.minute}`;
}
