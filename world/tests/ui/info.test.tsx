import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ITEMS, NEEDS } from "../../src/names";
import { INFO_TABS, searchFaq } from "../../src/panel/info";
import { ROOM_FACTS as ROOMS, stationFacts } from "../../src/panel/rooms-data";
import { stationPlan } from "../../src/station/plan";
import { INFO } from "../../src/panel/info-copy";
import { shortcutGroups } from "../../src/panel/help";
import { COACH_KEY } from "../../src/panel/status";
import { seriousViolations } from "./axe";
import { rig, settle, snapshot } from "./rig";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, "..", "..", "package.json"), "utf8")) as { version: string };
const layout = JSON.parse(readFileSync(join(here, "..", "..", "layout", "ev-yerlesimi.json"), "utf8")) as { rooms: Record<string, unknown>; items: { item: string; room: string }[] };
const life = readFileSync(join(here, "..", "..", "server", "src", "life.rs"), "utf8");

function shape(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(shape);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "category" ? x : shape(x)]));
  return typeof v;
}

async function openInfo(signed = true) {
  localStorage.setItem(COACH_KEY, "1");
  const r = await rig({ signed });
  if (signed) r.push(snapshot());
  await settle();
  const button = r.$('[data-action="info"]');
  expect(button).not.toBeNull();
  await act(async () => {
    fireEvent.click(button!);
  });
  await waitFor(() => expect(document.querySelector("[data-info]")).not.toBeNull());
  await settle();
  return r;
}

async function tab(key: string) {
  await act(async () => {
    fireEvent.click(document.querySelector(`[data-sub-tab="${key}"]`)!);
  });
  await settle(2);
}

describe("info window", () => {
  it("has the same shape in Turkish and English, down to every list and FAQ category", () => {
    expect(shape(INFO.en)).toEqual(shape(INFO.tr));
    expect(INFO.tr.faq.items.map((i) => i.category)).toEqual(INFO.en.faq.items.map((i) => i.category));
    for (const lang of ["tr", "en"] as const) {
      const all = JSON.stringify(INFO[lang]);
      expect(all).not.toMatch(/\{(?!n\}|v\})[a-z]+\}/);
      expect(INFO[lang].faq.items.every((i) => i.q && i.a && i.tags)).toBe(true);
    }
  });

  it("its numbers match the house: rooms, needs, pastimes and every listed item exists", () => {
    const rooms = Object.keys(layout.rooms).length;
    const places = new Set([...Object.keys(layout.rooms), ...layout.items.map((i) => i.room)]);
    expect(ROOMS.map((r) => r.key).sort()).toEqual([...places].sort());
    for (const i of layout.items) expect(ROOMS.find((r) => r.key === i.room)?.items.map((x) => x.kind), i.item).toContain(i.item);
    for (const lang of ["tr", "en"] as const) for (const r of ROOMS) expect(INFO[lang].guide.rooms[r.key], `${lang} ${r.key}`).toBeTruthy();
    expect(String(rooms)).toBe(INFO.en.intro.facts.rooms.value);
    expect(String(Object.keys(NEEDS).length)).toBe(INFO.en.intro.facts.needs.value);
    const count = (name: string) => Number(new RegExp(`pub const ${name}: \\[\\(&str, &str\\); (\\d+)\\]`).exec(life)?.[1] ?? NaN);
    expect(String(count("LEISURE") + count("ASKED"))).toBe(INFO.en.intro.facts.pastimes.value);
    for (const room of ROOMS) for (const { kind } of room.items) expect(ITEMS[kind], kind).toBeDefined();
  });

  it("opens from the header before signing in and shows every tab without serious axe violations", async () => {
    await openInfo(false);
    expect(document.querySelector("[data-info-intro]")).not.toBeNull();
    expect(document.querySelector("[data-info-line]")?.textContent).toBe(INFO.tr.line);
    for (const key of INFO_TABS) {
      await tab(key);
      expect(document.querySelector(`[data-sub-tab="${key}"]`)?.getAttribute("aria-selected")).toBe("true");
      expect(document.querySelector("#info-panel")?.textContent?.length ?? 0).toBeGreaterThan(200);
      expect(await seriousViolations(document.querySelector("[data-info]")!)).toEqual([]);
    }
  });

  it("walks the setup in six cards and lists every room and corridor of the house with its items", async () => {
    await openInfo();
    await tab("guide");
    expect(document.querySelectorAll("[data-guide-card]")).toHaveLength(6);
    expect(document.querySelectorAll("[data-house-card]")).toHaveLength(6);
    // Every house room and the corridor have a card; once the station has loaded, its venues and sections have one too.
    for (const r of ROOMS) expect(document.querySelector(`[data-room="${r.key}"]`), r.key).not.toBeNull();
    const venues = new Set(stationFacts(stationPlan()).map((r) => r.key));
    for (const c of document.querySelectorAll("[data-room]")) if (!ROOMS.some((r) => r.key === c.getAttribute("data-room"))) expect(venues.has(c.getAttribute("data-room")!)).toBe(true);
    expect(document.querySelector("[data-rooms]")?.closest("section")?.textContent).toContain(`${Object.keys(layout.rooms).length} oda`);
    expect(document.querySelector('[data-guide-card="key"]')?.textContent).toContain("Kime ait");
    expect(document.querySelector('[data-room="yatak"]')?.textContent).toContain(ITEMS.cryo_pod.tr);
    expect(document.querySelector('[data-room="koridor"]')?.textContent).toContain(ITEMS.chess_table.tr);
  });

  it("filters the FAQ by search and by category, and sends you to the guide when nothing fits", async () => {
    await openInfo();
    await tab("faq");
    const all = INFO.tr.faq.items.length;
    expect(document.querySelectorAll("[data-accordion-item]")).toHaveLength(all);
    const search = document.querySelector<HTMLInputElement>("[data-info-faq] input[type=search]")!;
    await act(async () => {
      fireEvent.change(search, { target: { value: "kriyo" } });
    });
    const hits = [...document.querySelectorAll("[data-accordion-item]")];
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(all);
    expect(hits[0].textContent).toContain("kapatınca");
    await act(async () => {
      fireEvent.change(search, { target: { value: "zzqqxx" } });
    });
    expect(document.querySelectorAll("[data-accordion-item]")).toHaveLength(0);
    await act(async () => {
      fireEvent.change(search, { target: { value: "" } });
    });
    await act(async () => {
      fireEvent.click(document.querySelector('[data-category="costs"]')!);
    });
    expect(document.querySelectorAll("[data-accordion-item]")).toHaveLength(INFO.tr.faq.items.filter((i) => i.category === "costs").length);
    await act(async () => {
      fireEvent.click([...document.querySelectorAll("[data-info-faq] aside button")].at(-1)!);
    });
    expect(document.querySelector("[data-info-guide]")).not.toBeNull();
  });

  it("searches folded Turkish and English words", () => {
    expect(searchFaq(INFO.tr.faq.items, "ANAHTARLIK", "all", "tr")[0].q).toContain("Anahtarlarım");
    expect(searchFaq(INFO.en.faq.items, "quiet hours", "all", "en")[0].q).toBe("What are quiet hours?");
    expect(searchFaq(INFO.en.faq.items, "", "people", "en")).toHaveLength(3);
  });

  it("reuses the shortcut sheet's groups, adds the mouse, and shows the version, licence and notices", async () => {
    await openInfo();
    await tab("keys");
    expect(document.querySelectorAll("[data-keys-group]")).toHaveLength(shortcutGroups().length + 1);
    expect(document.querySelector('[data-keys-group="scGroupChat"]')!.textContent).toContain("ya da");
    expect(document.querySelector('[data-keys-group="scGroupWorld"]')!.textContent).toContain("Önce evrene tıkla ya da Tab ile odaklan.");
    expect(document.querySelector('[data-keys-group="scGroupWorld"]')!.textContent).not.toMatch(/←ya da/);
    await tab("about");
    expect(document.querySelector("[data-info-version]")?.textContent).toBe(pkg.version);
    expect(document.querySelector("[data-info-about]")?.textContent).toContain("Apache License 2.0");
    const toggle = document.querySelector<HTMLButtonElement>('[data-reveal="ui"] button')!;
    expect(document.querySelector('[data-reveal="ui"] pre')).toBeNull();
    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(document.querySelector('[data-reveal="ui"] pre')?.textContent).toContain("BlackShard design kit");
  });
});
