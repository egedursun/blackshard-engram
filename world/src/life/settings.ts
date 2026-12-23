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
