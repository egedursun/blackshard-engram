import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TOOLS, ACTIVITIES } from "../../src/names";
import { COACH_KEY } from "../../src/panel/status";
import { StatusCard } from "../../src/ui/status-card";
import { seriousViolations } from "./axe";
import { rig, snapshot, named } from "./rig";

const card = () => document.querySelector("[data-status-card]") as HTMLElement | null;

const needs = [
  { need: "hunger", value: 70, tr: "Pek aç değilim", en: "I'm not very hungry" },
  { need: "thirst", value: 60, tr: "Biraz su içebilirim", en: "I could drink some water" },
  { need: "sleep", value: 15, tr: "Uykum var", en: "I'm sleepy" },
  { need: "hygiene", value: 80, tr: "Tertemizim", en: "I'm spotless" },
  { need: "oral", value: 55, tr: "Ağzım fena değil", en: "My mouth is all right" },
  { need: "toilet", value: 90, tr: "Tuvaletim yok", en: "I don't need the toilet" },
  { need: "movement", value: 40, tr: "Biraz hareketsiz kaldım", en: "I've been still a little long" },
];

const agent = (animation: string | null) => ({ actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: animation ? { actor: "agent", animation, item: null, start: 0, first_cycle_ms: 1 } : null, title: null });

const NATURAL_WORDS = new Set(["film", "sauna"]);

function naturalIn(id: string, phrase: string): boolean {
  return NATURAL_WORDS.has(id) && /^[a-z]+$/.test(id) && new RegExp(`(^|\\P{L})${id}(\\P{L}|$)`, "u").test(phrase) && phrase.trim().split(/\s+/).length >= 3;
}

describe("the status card above the world", () => {
  it("shows the agent's name and what it does in the UI language only", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ ...named("Lumen"), actors: [agent("artifact_create.typewriter")] }));
    expect(card()!.textContent).toContain("Lumen");
    expect(card()!.querySelector("[data-doing]")!.textContent).toBe("Bir belge yazıyor");
    r.push({ type: "animation_start", actor: "agent", animation: "coffee", item: "coffee_machine", start: 0, first_cycle_ms: 1 });
    expect(card()!.querySelector("[data-doing]")!.textContent).toBe("Kahve yapıyor");
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
    expect(card()!.querySelector("[data-doing]")!.textContent).toBe("1 işlem iznini bekliyor");
    act(() => r.c.setLang("en"));
    expect(card()!.querySelector("[data-doing]")!.textContent).toBe("1 action waiting for you");
    expect(card()!.textContent).not.toMatch(/Bekliyor|bekliyor/);
  });

  it("accepts an everyday word only whole and inside a full phrase", () => {
    expect(naturalIn("film", "Sinemada film izliyor")).toBe(true);
    expect(naturalIn("film", "film")).toBe(false);
    expect(naturalIn("film", "Sinemada filmi izliyor")).toBe(false);
    expect(naturalIn("sauna", "Spa merkezinde sauna keyfi yapıyor")).toBe(true);
    expect(naturalIn("sauna", "Spa merkezinde saunada")).toBe(false);
    expect(naturalIn("series", "Watching a series in the cinema")).toBe(false);
  });

  it("never shows an id for any tool or activity, unless the id is a reviewed everyday word used as a whole word in a full phrase", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [agent(null)] }));
    for (const id of [...Object.keys(TOOLS), ...Object.keys(ACTIVITIES)]) {
      r.push({ type: "animation_start", actor: "agent", animation: id, item: "typewriter", start: 0, first_cycle_ms: 1 });
      const text = card()!.textContent!;
      const doing = card()!.querySelector("[data-doing]")?.textContent ?? "";
      const natural = naturalIn(id, doing);
      if (!natural) expect(text, id).not.toContain(id);
      else expect(text.split(doing).join(""), id).not.toContain(id);
      expect(text, id).not.toMatch(/_|typewriter/);
    }
  });

  it("shows robots at work as one chip and the needs as meters that open with their sentences", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ jobs: [], actors: [agent(null), { actor: "robot-1", robot: true, job_id: "r", at: { x: 0, y: 0 }, walking: null, animation: null, title: "Teklifler" }, { actor: "robot-2", robot: true, job_id: "s", at: { x: 0, y: 0 }, walking: null, animation: null, title: null }], needs: { open: true, at: 0, needs } }));
    expect(card()!.querySelector("[data-robots-chip]")).toBeNull();
    expect(card()!.querySelector("[data-doing]")!.textContent).toBe("2 robottan rapor bekliyor");
    r.push({ type: "animation_start", actor: "agent", animation: "talk", item: null, start: 0, first_cycle_ms: 1 });
    expect(card()!.querySelector("[data-robots-chip]")!.textContent).toBe("2 robot çalışıyor");
    expect(card()!.querySelector("[data-doing]")!.textContent).toBe("Konuşuyor");
    const icons = [...card()!.querySelectorAll("[data-needs] > button [data-need]")].map((n) => n.getAttribute("data-need"));
    expect(icons).toEqual(["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"]);
    expect(card()!.querySelector('[data-need="sleep"]')!.hasAttribute("data-low")).toBe(true);
    expect(card()!.querySelector('[data-need="hunger"]')!.hasAttribute("data-low")).toBe(false);
    expect(card()!.textContent).not.toContain("Uykum var");
    fireEvent.click(card()!.querySelector("[data-needs] > button")!);
    const row = card()!.querySelector('[data-need-row="sleep"]')!;
    expect(row.textContent).toContain("Uyku");
    expect(row.textContent).toContain("Uykum var");
    expect(row.textContent).not.toMatch(/\d/);
    r.push({ type: "needs", open: true, at: 1, needs: needs.map((n) => (n.need === "sleep" ? { ...n, value: 90, tr: "Dinlenmişim" } : n)) });
    expect(card()!.querySelector('[data-need-row="sleep"]')!.textContent).toContain("Dinlenmişim");
    expect(await seriousViolations(card()!)).toEqual([]);
  });

  it("counts only the chores that wait and opens on hover or focus with how long each waited and what comes up next", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    const H = 3_600_000;
    const now = Date.now();
    const chores = [
      { chore: "dishes", since: now - 3 * H - 60_000, stages: [now - 3 * H - 60_000, now - 3 * H - 60_000, now + 9 * H] },
      { chore: "make_bed", since: now - 20 * 60_000, stages: [now - 20 * 60_000, now + 6 * H, now + 18 * H] },
      { chore: "dust", since: now + 5 * H - 60_000, stages: [now + 5 * H - 60_000, now + 29 * H, now + 53 * H] },
    ];
    r.push(snapshot({ actors: [agent(null)], needs: { open: true, at: 0, needs }, chores: { chores } }));
    const box = () => card()!.querySelector("[data-chores]") as HTMLElement;
    await waitFor(() => expect(box()).not.toBeNull());
    expect(box().getAttribute("data-count")).toBe("2");
    expect(box().querySelector("[data-nav-badge]")!.textContent).toBe("2");
    const button = box().querySelector("button")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-label")).toBe("Ev işleri: 2 iş bekliyor");
    expect(card()!.textContent).not.toContain("Bulaşık");
    fireEvent.mouseEnter(box());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const due = [...box().querySelectorAll("[data-chores-due] [data-chore-row]")].map((n) => n.textContent);
    expect(due).toEqual(["Bulaşık·3 saattir", "Yatak toplama·20 dakikadır"]);
    expect(box().querySelector('[data-chore-row="dishes"] [data-chore-stage]')!.getAttribute("data-chore-stage")).toBe("2");
    expect([...box().querySelectorAll("[data-chores-upcoming] [data-chore-row]")].map((n) => n.textContent)).toEqual(["Toz alma·5 saat sonra"]);
    expect(box().querySelector("[data-chores-upcoming]")!.className).toContain("opacity-60");
    expect(await seriousViolations(card()!)).toEqual([]);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    act(() => r.c.setLang("en"));
    act(() => button.focus());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect([...box().querySelectorAll("[data-chore-row]")].map((n) => n.textContent)).toEqual(["Dishes·3 hours", "Making the bed·20 minutes", "Dusting·in 5 hours"]);
    act(() => button.blur());
    r.push({ type: "chores", chores: [{ ...chores[0], done: 40 }, chores[1], chores[2]] });
    act(() => r.c.setLang("tr"));
    fireEvent.mouseEnter(box());
    expect(box().querySelector('[data-chore-row="dishes"] [data-chore-part]')!.textContent).toBe("Yarım kaldı · %40");
    expect(box().querySelector('[data-chore-row="make_bed"] [data-chore-part]')).toBeNull();
    expect(await seriousViolations(card()!)).toEqual([]);
    fireEvent.mouseLeave(box());
    act(() => r.c.setLang("en"));
    r.push({ type: "chores", chores: [] });
    expect(box().getAttribute("data-count")).toBe("0");
    expect(box().querySelector("[data-nav-badge]")).toBeNull();
    fireEvent.click(button);
    expect(box().querySelector("[data-chores-none]")!.textContent).toBe("No chores waiting");
  });

  it("shows the controls coachmark once and never again after it is dismissed", async () => {
    localStorage.removeItem(COACH_KEY);
    const canvas = document.createElement("canvas");
    canvas.id = "world";
    document.body.append(canvas);
    const r = await rig();
    r.push(snapshot());
    expect(document.querySelector("[data-coachmark]")).not.toBeNull();
    act(() => {
      canvas.dispatchEvent(new Event("pointerdown"));
    });
    expect(document.querySelector("[data-coachmark]")).toBeNull();
    expect(localStorage.getItem(COACH_KEY)).toBe("1");
    r.mounted.root.unmount();
    const again = await rig();
    again.push(snapshot());
    expect(document.querySelector("[data-coachmark]")).toBeNull();
  });
});

describe("the header's connection chip", () => {
  it("says the steps are off, and how to turn them on, instead of an amber “Connected”", async () => {
    const r = await rig();
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "setup", hooks: "setup", warning: null, engram: null } }));
    const chip = () => r.$("[data-status]")!;
    expect(chip().textContent).toContain("Adımlar kapalı");
    expect(chip().textContent).toContain("İş ve araç adımlarını bildir");
    expect(chip().textContent).not.toContain("Bağlı");
    expect(chip().textContent).not.toContain("Kurulmamış");
    expect(r.$("[data-warning=steps_setup]")?.textContent).toContain("İş ve araç adımları kapalı.");
    expect(r.$("[data-warning=steps_setup]")?.textContent).not.toContain("Bağlantıyı World'ün çalıştığı bilgisayarda");
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "setup", hooks: "reconnect", warning: null, engram: null } }));
    expect(chip().textContent).toContain("Adımlar gelmiyor");
    expect(r.$("[data-warning=steps_reconnect]")?.textContent).toContain("BlackShard'dan iş ve araç adımları gelmiyor.");
    act(() => r.c.setLang("en"));
    expect(chip().textContent).toContain("No steps arriving");
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, hooks: "linked", warning: null, engram: null } }));
    expect(chip().textContent).toContain("Connected");
    const text = chip().querySelector("[data-status-text]")!;
    expect(text.className).toContain("gap-1");
    expect(text.textContent).toBe("Connected· Ev");
  });

  it("keeps the age line beside or under a long engram name instead of squeezing it away", () => {
    const { container } = render(<StatusCard name="Deniz Yıldırım Uzunsoyadlıoğlu" about="BlackShard engramı · 36 yaşında" doing="Dinleniyor" />);
    const name = container.querySelector("[data-engram-name]")!;
    const line = name.parentElement!;
    expect(line.className).toContain("flex-wrap");
    expect(line.className).toContain("flex-auto");
    expect(name.className).not.toMatch(/truncate|line-clamp|overflow-hidden/);
    const about = container.querySelector("[data-engram-about]")!;
    expect(about.className).toContain("max-w-full");
    expect(about.textContent).toBe("BlackShard engramı · 36 yaşında");
  });
});
