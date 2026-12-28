import type { CalendarView, ServerEnvelope, StationView } from "../protocol";

export const RESTING: CalendarView = {
  date: "2026-07-15",
  time: "12:00",
  weekday: 3,
  zone: "local",
  offset_minutes: 0,
  season: "summer",
  part: "noon",
  mix: { winter: 0, spring: 0, summer: 1, autumn: 0 },
  daylight: 1,
  dusk: 0,
  day_fraction: 0.5,
  station: { water: 88, oxygen: 96, battery: 86, solar_kw: 13.6, draw_kw: 4.7, state: "charging", water_normal: 88, oxygen_normal: 96, battery_normal: 86, solar_normal_kw: 13.6 },
};

export function calendarIn(env: ServerEnvelope): CalendarView | null {
  const e = env.event;
  if (e.type === "snapshot") return e.calendar ?? null;
  if (e.type !== "calendar") return null;
  const { type, ...view } = e;
  void type;
  return view;
}

export function stationIn(env: ServerEnvelope): StationView | null {
  const e = env.event;
  if (e.type === "station") {
    const { type, ...view } = e;
    void type;
    return view;
  }
  return calendarIn(env)?.station ?? null;
}

const NUMBERS = ["daylight", "dusk", "day_fraction"] as const;
const SEASONS = ["winter", "spring", "summer", "autumn"] as const;

export function calendarParam(search: string): CalendarView | null {
  const raw = new URLSearchParams(search).get("calendar");
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as CalendarView;
    if (!v || typeof v !== "object" || !v.mix) return null;
    if (!NUMBERS.every((k) => Number.isFinite(v[k])) || !SEASONS.every((s) => Number.isFinite(v.mix[s]))) return null;
    return v;
  } catch {
    return null;
  }
}
