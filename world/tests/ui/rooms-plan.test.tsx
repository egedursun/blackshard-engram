import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EK_B, IN_PLACE } from "../../src/anim/ekb";
import { ACTIVITIES, ITEMS, NEEDS, TOOLS, baseId } from "../../src/names";
import { INFO } from "../../src/panel/info-copy";
import { RoomsSection } from "../../src/panel/rooms";
import { ASKED_RULES, CORRIDOR, EXERCISE_RULES, HOUSE_STATS, LEISURE_RULES, LIFE_RULES, NAP_SEATS, MEAL_SPOTS, ROOM_FACTS, SPOT_RULES, STAGED_RULES, outlineOf, spaceRects } from "../../src/panel/rooms-data";
import { ROOMS as ROOM_NAMES } from "../../src/panel/story";
import { seriousViolations } from "./axe";

const here = dirname(fileURLToPath(import.meta.url));
const rust = (file: string) => readFileSync(join(here, "..", "..", "server", "src", file), "utf8");
const LIFE_RS = rust("life.rs");
const RULES_RS = rust("rules.rs");
const COOKING_RS = rust("rules/cooking.rs");
const MUSIC_RECORD = /pub const RECORD: &str = "([a-z_]+)";/.exec(rust("rules/music.rs"))![1];
const STUDIO_STOVE = /pub const STOVE: &str = "([a-z_]+)";/.exec(rust("rules/cooking.rs"))![1];
const CHANGING_CABIN = /pub const CABIN: &str = "([a-z_]+)";/.exec(rust("rules/spa.rs"))![1];
const layout = JSON.parse(readFileSync(join(here, "..", "..", "layout", "ev-yerlesimi.json"), "utf8")) as {
  rooms: Record<string, { x: number; y: number; w: number; h: number }>;
  doors: { room: string }[];
  items: { item: string; room: string }[];
  spaces: Record<string, { x: number; y: number; w: number; h: number }>;
};

function tuples(source: string, name: string): string[][] {
  const body = new RegExp(`pub const ${name}: [^=]+= \\[([\\s\\S]*?)\\];`).exec(source)?.[1];
  if (!body) throw new Error(`no ${name}`);
  return [...body.matchAll(/\(([^()]*)\)/g)].map((m) => [...m[1].matchAll(/"([^"]*)"|\b([A-Z][A-Z_]+)(?:\[(\d+)\])?/g)].map((t) => t[1] ?? resolve(t[2], t[3])));
}

function strings(source: string, name: string): string[] {
  const body = new RegExp(`pub const ${name}: [^=]+= \\[([^\\]]*)\\];`).exec(source)?.[1];
  if (!body) throw new Error(`no ${name}`);
  return [...body.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
}

function resolve(constant: string, index?: string): string {
  if (index !== undefined) return strings(RULES_RS, constant)[Number(index)];
  const m = new RegExp(`pub const ${constant}: &str = "([^"]+)";`).exec(LIFE_RS);
  if (!m) throw new Error(`no ${constant}`);
  return m[1];
}

function drift(mirror: string, ours: readonly (readonly string[])[], server: string, theirs: string[][]): string[] {
  const key = (t: readonly string[]) => JSON.stringify(t);
  const mine = ours.map(key);
  const real = theirs.map(key);
  const out = [
    ...real.filter((t) => !mine.includes(t)).map((t) => `rooms-data.ts ${mirror} lacks ${t} that ${server} has`),
    ...mine.filter((t) => !real.includes(t)).map((t) => `rooms-data.ts ${mirror} still lists ${t} that ${server} no longer has`),
  ];
  if (out.length === 0 && mine.join() !== real.join()) out.push(`rooms-data.ts ${mirror} lists the same entries as ${server} in another order`);
  return out;
}

const kindsIn = (room: string) => new Set(layout.items.filter((i) => i.room === room).map((i) => i.item));

function show(lang: "tr" | "en" = "tr") {
  const g = INFO[lang].guide;
  return render(<RoomsSection lang={lang} p={g.plan} kicker={g.roomsSection.kicker} title={g.roomsSection.title} body={g.roomsSection.body ?? ""} roles={g.rooms} />);
}

describe("the house section of the guide", () => {
  it("mirrors the server's life rules word for word", () => {
    expect([
      ...drift("LIFE_RULES", LIFE_RULES, "life.rs LIFE", tuples(LIFE_RS, "LIFE").map((t) => t.slice(0, 3))),
      ...drift("EXERCISE_RULES", EXERCISE_RULES, "life.rs EXERCISES", tuples(LIFE_RS, "EXERCISES")),
      ...drift("LEISURE_RULES", LEISURE_RULES, "life.rs LEISURE", tuples(LIFE_RS, "LEISURE")),
      ...drift("ASKED_RULES", ASKED_RULES, "life.rs ASKED", tuples(LIFE_RS, "ASKED")),
      ...drift("STAGED_RULES", STAGED_RULES, "life.rs STAGED", tuples(LIFE_RS, "STAGED")),
      ...drift("NAP_SEATS", NAP_SEATS.map((s) => [s]), "rules.rs NAP_SEATS", strings(RULES_RS, "NAP_SEATS").map((s) => [s])),
    ]).toEqual([]);
    expect(HOUSE_STATS.pastimes).toBe(Number(INFO.en.intro.facts.pastimes.value));
    expect(HOUSE_STATS.rooms).toBe(Number(INFO.en.intro.facts.rooms.value));
    expect(HOUSE_STATS.needs).toBe(Object.keys(NEEDS).length);
    expect(HOUSE_STATS.items).toBe(layout.items.length);
  });

  it("draws the plan from the layout: one shape per room and the corridor, nothing more", () => {
    const { container } = show();
    const drawn = [...container.querySelectorAll("[data-plan] [data-plan-room]")].map((e) => e.getAttribute("data-plan-room"));
    const rooms = drawn.filter((k) => k !== CORRIDOR);
    expect(rooms).toHaveLength(Object.keys(layout.rooms).length);
    expect([...rooms].sort()).toEqual(Object.keys(layout.rooms).sort());
    expect(drawn).toContain(CORRIDOR);
    for (const [key, r] of Object.entries(layout.rooms)) {
      const shape = container.querySelector(`[data-plan-room="${key}"] polygon`)!;
      expect(shape.getAttribute("points"), key).toBe(`${r.x},${r.y} ${r.x + r.w},${r.y} ${r.x + r.w},${r.y + r.h} ${r.x},${r.y + r.h}`);
      expect(outlineOf(key).length, key).toBe(4 + layout.doors.filter((d) => d.room === key).length);
    }
  });

  it("derives every card from the rules and the layout, in both languages", () => {
    for (const lang of ["tr", "en"] as const) {
      const { container, unmount } = show(lang);
      const cards = [...container.querySelectorAll<HTMLElement>("[data-rooms] [data-room]")];
      expect(cards.map((c) => c.dataset.room).sort()).toEqual([...new Set([...Object.keys(layout.rooms), ...layout.items.map((i) => i.room)])].sort());
      for (const card of cards) {
        const key = card.dataset.room!;
        const kinds = kindsIn(key);
        const facts = ROOM_FACTS.find((r) => r.key === key)!;
        const needs = tuples(LIFE_RS, "LIFE")
          .filter(([a, , item]) => (item ? [item, ...(a === "eat" ? [STUDIO_STOVE] : [])] : tuples(LIFE_RS, "EXERCISES").map((e) => e[1])).some((k) => kinds.has(k)))
          .map(([, need]) => need);
        const leisure = tuples(LIFE_RS, "LEISURE").filter(([, item]) => kinds.has(item)).map(([a]) => a);
        const spots = [...(kinds.has(MUSIC_RECORD) && !leisure.includes("listen_music") ? ["listen_music"] : []), ...(kinds.has(CHANGING_CABIN) && !leisure.includes("wardrobe") ? ["wardrobe"] : [])];
        const pastimes = [...leisure, ...spots, ...(strings(RULES_RS, "NAP_SEATS").some((s) => kinds.has(s)) ? ["nap"] : []), ...tuples(LIFE_RS, "STAGED").filter(([, item]) => kinds.has(item)).map(([a]) => a)];
        const tools = [...new Set([...kinds].flatMap((k) => EK_B.filter((l) => l.group === "tool" && l.item === k && l.item !== IN_PLACE).map((l) => baseId(l.id))))];
        expect(facts.needs, key).toEqual(needs);
        expect(facts.pastimes, key).toEqual(pastimes);
        expect(SPOT_RULES).toEqual([["listen_music", MUSIC_RECORD], ["wardrobe", CHANGING_CABIN]]);
        expect(facts.tools, key).toEqual(tools);
        expect(facts.purpose, key).toBe(needs.length ? "life" : tools.length ? "work" : pastimes.length ? "leisure" : "soon");
        expect(card.dataset.purpose).toBe(facts.purpose);
        const text = card.textContent!;
        expect(text).toContain(ROOM_NAMES[key][lang]);
        for (const n of needs) expect(text, `${key} ${n}`).toContain(NEEDS[n][lang]);
        for (const a of pastimes) expect(text, `${key} ${a}`).toContain(ACTIVITIES[a][lang]);
        for (const k of kinds) expect(text, `${key} ${k}`).toContain(ITEMS[k][lang]);
        for (const t of tools.slice(0, 4)) expect(text, `${key} ${t}`).toContain(TOOLS[t][lang]);
        if (tools.length > 4) expect(card.querySelector("[data-room-more]")?.textContent, key).toContain(String(tools.length - 4));
        const placed = layout.items.filter((i) => i.room === key).length;
        expect(facts.placed).toBe(placed);
        if (placed === 0) {
          expect(card.querySelector("[data-room-empty]"), key).not.toBeNull();
          expect(text).toContain(INFO[lang].guide.plan.emptyTitle);
        } else {
          expect(card.querySelector("[data-room-items]")?.textContent, key).toContain(String(placed));
        }
        const r = layout.rooms[key];
        const size = card.querySelector("[data-room-size]")!.textContent!;
        if (r) expect(size, key).toContain(`${new Intl.NumberFormat(lang === "tr" ? "tr-TR" : "en-GB", { maximumFractionDigits: 1 }).format(r.w)} × `);
        else expect(size).toBe(INFO[lang].guide.plan.between);
      }
      unmount();
    }
    expect(ROOM_FACTS.filter((r) => r.purpose === "soon").map((r) => r.key).sort()).toEqual(Object.keys(layout.rooms).filter((k) => kindsIn(k).size === 0).sort());
  });

  it("draws every furnished room with its room colour and solid outline, and leaves no reserved space where a room stands", () => {
    expect(MEAL_SPOTS.map((k) => `pub const STOVE: &str = "${k}";`).every((line) => COOKING_RS.includes(line))).toBe(true);
    const { container } = show();
    for (const key of Object.keys(layout.rooms)) {
      if (kindsIn(key).size === 0) continue;
      const facts = ROOM_FACTS.find((r) => r.key === key)!;
      expect(facts.purpose, key).not.toBe("soon");
      const shape = container.querySelector(`[data-plan-room="${key}"] polygon`)!;
      expect(shape.getAttribute("stroke-dasharray"), key).toBeNull();
    }
    for (const sp of spaceRects())
      for (const [key, r] of Object.entries(layout.rooms)) {
        const overlap = Math.min(sp.x + sp.w, r.x + r.w) - Math.max(sp.x, r.x) > 0.01 && Math.min(sp.y + sp.h, r.y + r.h) - Math.max(sp.y, r.y) > 0.01;
        expect(overlap, `${sp.key} over ${key}`).toBe(false);
      }
    expect(Object.keys(layout.spaces).filter((k) => k.startsWith("ayrilmis"))).toEqual([]);
  });

  it("lights a room's card from the plan by pointer and keyboard, and jumps to it on click or Enter", async () => {
    const { container } = show("en");
    const shape = container.querySelector<SVGGElement>('[data-plan] [data-plan-room="banyo"]')!;
    const card = () => container.querySelector<HTMLElement>('[data-rooms] [data-room="banyo"]')!;
    expect(shape.getAttribute("tabindex")).toBe("0");
    expect(shape.getAttribute("role")).toBe("button");
    fireEvent.mouseEnter(shape);
    expect(card().dataset.active).toBe("true");
    expect(container.querySelector("[data-plan-inspect]")?.getAttribute("data-plan-inspect")).toBe("banyo");
    fireEvent.mouseLeave(shape);
    expect(card().dataset.active).toBeUndefined();
    act(() => shape.focus());
    expect(card().dataset.active).toBe("true");
    fireEvent.keyDown(shape, { key: "Enter" });
    expect(document.activeElement).toBe(card());
    const gym = container.querySelector<SVGGElement>('[data-plan] [data-plan-room="spor"]')!;
    fireEvent.click(gym);
    expect(document.activeElement).toBe(container.querySelector('[data-rooms] [data-room="spor"]'));
    expect(await seriousViolations(container)).toEqual([]);
  });
});
