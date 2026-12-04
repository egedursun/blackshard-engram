import type { Messages } from "../tr";

export const format: Messages["format"] = {
  date: (y: string, m: string, d: string) => `${m}/${d}/${y}`,
  hoursMinutes: (h: string, m: string) => `${h} hr ${m} min`,
  minutesSeconds: (m: string, s: string) => `${m} min ${s} sec`,
  seconds: (s: string) => `${s} sec`,
  justNow: "just now",
  secondsAgo: (n: string) => `${n} sec ago`,
  minutesAgo: (n: string) => `${n} min ago`,
  hoursAgo: (n: string) => `${n} hr ago`,
};
