import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { COACH_KEY, SEASON_SLOT } from "../../src/panel/status";
import { EMPTY, reduce } from "../../src/presence/store";
import type { CalendarView, ServerEnvelope } from "../../src/protocol";
import { seriousViolations } from "./axe";
import { rig, snapshot } from "./rig";

const chip = () => document.querySelector("[data-season-chip]") as HTMLElement | null;

const winterNoon: CalendarView = {
  date: "2026-12-25",
  time: "13:06",
  weekday: 5,
  zone: "Europe/Istanbul",
  offset_minutes: 180,
  season: "winter",
  part: "noon",
  mix: { winter: 1, spring: 0, summer: 0, autumn: 0 },
  daylight: 1,
  dusk: 0,
  day_fraction: 13.1 / 24,
  station: { water: 88, oxygen: 96, battery: 86, solar_kw: 13.6, draw_kw: 4.7, state: "charging", water_normal: 88, oxygen_normal: 96, battery_normal: 86, solar_normal_kw: 13.6 },
};

const springMorning: CalendarView = { ...winterNoon, date: "2027-03-01", time: "08:20", weekday: 1, season: "spring", part: "morning", mix: { winter: 0.5, spring: 0.5, summer: 0, autumn: 0 }, daylight: 0.9, dusk: 0.4, day_fraction: 8.33 / 24 };

const env = (event: Record<string, unknown>, seq = 1) => ({ seq, server_time: 0, event }) as unknown as ServerEnvelope;

describe("the date, time and season chip", () => {
  it("keeps the server's calendar as it is and takes each newer one", () => {
    let p = reduce(EMPTY, env(snapshot({ actors: [], calendar: winterNoon })));
    expect(p.calendar).toEqual(winterNoon);
    p = reduce(p, env({ type: "calendar", ...springMorning }, 2));
    expect(p.calendar).toEqual(springMorning);
    expect(reduce(EMPTY, env(snapshot({ actors: [] }))).calendar).toBeNull();
  });

  it("shows the time, the day, the season and the part of the day in the UI language", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [] }));
    expect(chip()).toBeNull();
    r.push(snapshot({ actors: [], calendar: winterNoon }));
    expect(chip()!.getAttribute("data-season-chip")).toBe("winter");
    expect(chip()!.querySelector("time")!.textContent).toBe("13:06");
    expect(chip()!.textContent).toContain("25 Aralık Cuma");
    expect(chip()!.textContent).toContain("Kış");
    expect(chip()!.textContent).toContain("Öğle");
    expect(chip()!.getAttribute("aria-label")).toBe("25 Aralık 2026 Cuma, saat 13:06 · Kış, öğle");
    r.push({ type: "calendar", ...springMorning });
    expect(chip()!.getAttribute("data-season-chip")).toBe("spring");
    expect(chip()!.getAttribute("data-part")).toBe("morning");
    expect(chip()!.textContent).toContain("08:20");
    expect(chip()!.textContent).toContain("İlkbahar");
    act(() => r.c.setLang("en"));
    expect(chip()!.textContent).toContain("Monday 1 March");
    expect(chip()!.textContent).toContain("Spring");
    expect(chip()!.textContent).toContain("Morning");
    expect(chip()!.textContent).not.toMatch(/İlkbahar|Sabah|Pazartesi/);
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("sits on its own at the top right of the scene, left of the panel, apart from the status card, and drops to the bottom right below the app's minimum width", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [], calendar: winterNoon }));
    const slot = chip()!.closest("[data-season-slot]") as HTMLElement;
    expect(slot).not.toBeNull();
    expect(slot.parentElement).toBe(document.body);
    expect(document.querySelector("[data-status-slot]")!.contains(chip())).toBe(false);
    expect(document.querySelector("[data-status-slot] [data-status-card]")).not.toBeNull();
    for (const c of ["fixed", "top-4", "right-[calc(var(--panel-w)+16px)]", "justify-end", "pointer-events-none"]) expect(SEASON_SLOT.split(" ")).toContain(c);
    expect(slot.className).toBe(SEASON_SLOT);
    expect(SEASON_SLOT).toContain("max-w-[calc(100%-var(--panel-w)-376px)]");
    for (const c of ["max-[1039px]:top-auto", "max-[1039px]:bottom-4", "max-[1039px]:max-w-[calc(100%-var(--panel-w)-32px)]"]) expect(SEASON_SLOT.split(" ")).toContain(c);
    expect(chip()!.className).toContain("min-w-0");
    expect(chip()!.querySelector("time + span")!.className).toContain("truncate");
  });
});
