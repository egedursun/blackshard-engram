// How much it is night for the light a held prop casts (the tablet's screen on the face): 0 by day, 1 at night. The
// main loop sets it from the daylight with the lamp pools' level (main.ts `sky`).
export const NIGHT = { k: 0 };

export function setNight(k: number): void {
  NIGHT.k = Math.min(1, Math.max(0, k));
}
