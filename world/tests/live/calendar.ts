import type { CalendarView } from "../../src/protocol";

export const NOON: CalendarView = {
  date: "2026-07-15",
  time: "13:00",
  weekday: 3,
  zone: "Europe/Istanbul",
  offset_minutes: 180,
  season: "summer",
  part: "noon",
  mix: { winter: 0, spring: 0, summer: 1, autumn: 0 },
  daylight: 1,
  dusk: 0,
  day_fraction: 13 / 24,
  station: { water: 88, oxygen: 20.9, battery: 86, solar_kw: 13.6, draw_kw: 4.7, state: "charging" },
};
