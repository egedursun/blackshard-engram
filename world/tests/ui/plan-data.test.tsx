import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "@testing-library/react";
import { Layers } from "lucide-react";
import { describe, expect, it } from "vitest";

import { house, type Box } from "../../src/house";
import { INFO, fill } from "../../src/panel/info-copy";
import { ROOM_ICON, RoomsSection, SECTION_ICON, SPACE_ICON, SPACE_LOOK, TONE, VENUE_ICON, extentDims } from "../../src/panel/rooms";
import { CORRIDOR, PLAN_DATA, bounds, byPurpose, planData, type HouseData, type PlanData } from "../../src/panel/rooms-data";
import { ROOMS as ROOM_NAMES } from "../../src/panel/story";
import { stationPlan, type StationPlan } from "../../src/station/plan";

// The About plan, its legend, stats, room cards and station layer are drawn only from the house and station data:
// every outline, label, tone, dash and icon here is read back from the rendered page and compared with the data.
const here = dirname(fileURLToPath(import.meta.url));
const LANGS = ["tr", "en"] as const;
const pts = (x: number, y: number, w: number, h: number) => `${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`;
const boxPts = (b: Box) => pts(b[0], b[1], b[2] - b[0], b[3] - b[1]);

function show(lang: (typeof LANGS)[number], data: PlanData = PLAN_DATA, station: StationPlan | null = stationPlan()) {
  const g = INFO[lang].guide;
  return render(<RoomsSection lang={lang} p={g.plan} kicker="" title="" body="" roles={g.rooms} data={data} station={station} />);
}

function roomName(key: string, lang: (typeof LANGS)[number]): string {
  return (ROOM_NAMES as Record<string, Record<string, string> | undefined>)[key]?.[lang] ?? key;
}

function checkAll(c: HTMLElement, lang: (typeof LANGS)[number], data: PlanData, station: StationPlan | null): void {
  const p = INFO[lang].guide.plan;
  // Rooms on the plan.
  for (const r of data.facts.filter((f) => f.rect)) {
    const g = c.querySelector(`[data-plan] [data-plan-room="${r.key}"]`);
    expect(g, r.key).not.toBeNull();
    const rect = r.rect!;
    expect(g!.querySelector("polygon")!.getAttribute("points"), `${r.key} outline`).toBe(pts(rect.x, rect.y, rect.w, rect.h));
    expect(g!.getAttribute("data-tone"), `${r.key} tone`).toBe(r.purpose);
    expect(g!.querySelector("polygon")!.getAttribute("class"), `${r.key} fill`).toContain(TONE[r.purpose].fill);
    expect(g!.querySelector("path")!.getAttribute("stroke-dasharray") !== null, `${r.key} dashed`).toBe(r.purpose === "soon");
    const label = g!.querySelector("[data-label]")!;
    expect(label.getAttribute("data-label"), `${r.key} label`).toBe(roomName(r.key, lang));
    expect(label.getAttribute("data-icon"), `${r.key} icon`).toBe((ROOM_ICON[r.key] ?? Layers).displayName);
  }
  // Open spaces: outline, label, icon and look from their kind; a courtyard never wears the "coming soon" look.
  const spaces = Object.entries(data.house.spaces);
  expect(c.querySelectorAll("[data-plan] [data-space]").length).toBe(spaces.length);
  for (const [key, sp] of spaces) {
    const g = c.querySelector(`[data-plan] [data-space="${key}"]`)!;
    expect(g, key).not.toBeNull();
    const poly = g.querySelector("polygon")!;
    expect(poly.getAttribute("points"), `${key} outline`).toBe(pts(sp.x, sp.y, sp.w, sp.h));
    expect(g.getAttribute("data-kind")).toBe(sp.kind);
    expect(poly.getAttribute("stroke-dasharray") !== null, `${key} dashed`).toBe(SPACE_LOOK[sp.kind].dashed);
    expect(poly.getAttribute("class")).toContain(SPACE_LOOK[sp.kind].off);
    const label = g.querySelector("[data-label]")!;
    expect(label.getAttribute("data-label"), `${key} label`).toBe(p.spaces[sp.kind]);
    expect(label.getAttribute("data-icon")).toBe(SPACE_ICON[sp.kind].displayName);
    if (sp.kind === "court") {
      expect(poly.getAttribute("stroke-dasharray"), `${key} is a finished courtyard`).toBeNull();
      expect(poly.getAttribute("class")).not.toContain(TONE.soon.fill);
      expect(poly.getAttribute("class")).not.toContain("stroke-foreground/20");
    }
  }
  expect(c.querySelectorAll("[data-plan] [data-plan-room]").length).toBe(data.facts.filter((f) => f.rect || f.key === CORRIDOR).length);
  // Room cards.
  for (const r of data.facts) {
    const card = c.querySelector(`[data-room="${r.key}"]`);
    expect(card, `${r.key} card`).not.toBeNull();
    expect(card!.getAttribute("data-purpose"), `${r.key} card purpose`).toBe(r.purpose);
    expect(card!.getAttribute("data-icon"), `${r.key} card icon`).toBe((ROOM_ICON[r.key] ?? Layers).displayName);
  }
  // Legend and stats.
  const groups = byPurpose(data.facts);
  expect([...c.querySelectorAll("[data-plan-legend] [data-legend]")].map((e) => [e.getAttribute("data-legend"), Number(e.getAttribute("data-count"))])).toEqual(groups.map((g) => [g.purpose, g.rooms.length]));
  const stats = c.querySelector("[data-rooms-stats]")!.textContent!;
  for (const v of [data.stats.rooms, data.stats.items, data.stats.pastimes, data.stats.needs]) expect(stats).toContain(String(v));
  // The size under the plan is the extent drawn: the house, and the station once it is shown.
  const b = bounds(data.house);
  const shown: Box = station ? [Math.min(b[0], station.hull[0]), Math.min(b[1], station.hull[1]), Math.max(b[2], station.hull[2]), Math.max(b[3], station.hull[3])] : b;
  expect(c.querySelector("[data-plan]")!.textContent).toContain(fill(p.size, { v: extentDims(lang, shown) }));
  // Station venues and sections.
  if (!station) {
    expect(c.querySelector("[data-plan-station]")).toBeNull();
    return;
  }
  for (const v of station.venues) {
    const g = c.querySelector(`[data-plan-venue="${v.id}"]`);
    expect(g, v.id).not.toBeNull();
    expect(g!.getAttribute("data-tone"), `${v.id} tone`).toBe(v.pending ? "soon" : "leisure");
    expect(g!.getAttribute("data-pending")).toBe(v.pending ? "1" : "0");
    const places = v.sections.length ? v.sections.map((s) => ({ id: s.id, box: s.box, pending: v.pending || s.pending, el: g!.querySelector(`[data-plan-section="${s.id}"]`), name: p.station.sections[s.id as keyof typeof p.station.sections] ?? s.id, icon: SECTION_ICON[s.id] })) : [{ id: v.id, box: v.box, pending: v.pending, el: g!.querySelector(`[data-plan-place="${v.id}"]`), name: p.station.venues[v.id as keyof typeof p.station.venues] ?? v.id, icon: VENUE_ICON[v.id] }];
    expect(g!.querySelectorAll("[data-plan-section], [data-plan-place]").length).toBe(places.length);
    for (const s of places) {
      expect(s.el, `${v.id}/${s.id}`).not.toBeNull();
      const polys = s.el!.querySelectorAll("polygon");
      expect(polys[0].getAttribute("points"), `${v.id}/${s.id} outline`).toBe(boxPts(s.box));
      expect(s.el!.getAttribute("data-tone"), `${v.id}/${s.id} tone`).toBe(s.pending ? "soon" : "leisure");
      expect(polys[0].getAttribute("class")).toContain((s.pending ? TONE.soon : TONE.leisure).fill);
      expect(polys[1].getAttribute("stroke-dasharray") !== null, `${v.id}/${s.id} dashed`).toBe(s.pending);
      const label = s.el!.querySelector("[data-label]")!;
      expect(label.getAttribute("data-label"), `${v.id}/${s.id} label`).toBe(s.pending ? `${s.name} · ${p.station.soon}` : s.name);
      expect(label.getAttribute("data-icon"), `${v.id}/${s.id} icon`).toBe(s.icon.displayName);
      expect(s.el!.getAttribute("aria-label")).toBe(`${s.name}, ${s.pending ? p.station.soon : p.station.open}`);
    }
  }
}

function mutate(change: (h: HouseData) => void): PlanData {
  const h = structuredClone(house) as HouseData;
  change(h);
  return planData(h);
}

describe("the About plan follows the house and station data", () => {
  for (const lang of LANGS) {
    it(`draws every room, card, legend entry, stat, venue and section from the data (${lang})`, () => {
      const { container } = show(lang);
      checkAll(container, lang, PLAN_DATA, stationPlan());
      const kafe = stationPlan().venues.find((v) => v.id === "kafe")!;
      expect(kafe.pending).toBe(false);
      expect(container.querySelector('[data-plan-venue="kafe"]')!.getAttribute("data-tone")).toBe("leisure");
      expect(container.querySelector('[data-plan-section="kafe"]')!.getAttribute("data-tone")).toBe("leisure");
      for (const s of kafe.sections.filter((x) => x.pending)) expect(container.querySelector(`[data-plan-section="${s.id}"]`)!.getAttribute("data-tone")).toBe("soon");
    });

    it(`follows a renamed, emptied and resized room (${lang})`, () => {
      const data = mutate((h) => {
        const rooms = h.rooms as Record<string, (typeof h.rooms)[string]>;
        rooms.salon2 = rooms.salon;
        delete rooms.salon;
        for (const i of h.items) if (i.room === "salon") i.room = "salon2";
        for (const d of h.doors) if (d.room === "salon") d.room = "salon2";
        h.items = h.items.filter((i) => i.room !== "banyo");
        rooms.spor = { ...rooms.spor, w: rooms.spor.w + 1 };
      });
      expect(data.facts.find((f) => f.key === "banyo")!.purpose).toBe("soon");
      const { container } = show(lang, data);
      checkAll(container, lang, data, stationPlan());
      expect(container.querySelector('[data-plan-room="salon"]')).toBeNull();
      expect(container.querySelector('[data-plan-room="salon2"] [data-label]')!.getAttribute("data-label")).toBe("salon2");
      expect(container.querySelector('[data-plan-room="banyo"]')!.getAttribute("data-dashed")).toBe("1");
    });

    it(`follows a venue that opens, one that closes and a section that is added (${lang})`, () => {
      const st = stationPlan();
      const flipped: StationPlan = {
        ...st,
        venues: st.venues.map((v) => (v.id === "kafe" ? { ...v, pending: true } : v.id === "park" ? { ...v, pending: false, sections: [{ id: "bar", box: [v.box[0], v.box[1], (v.box[0] + v.box[2]) / 2, v.box[3]] as Box, pending: false }] } : v)),
      };
      const { container } = show(lang, PLAN_DATA, flipped);
      checkAll(container, lang, PLAN_DATA, flipped);
      expect(container.querySelector('[data-plan-venue="kafe"]')!.getAttribute("data-tone")).toBe("soon");
      expect(container.querySelector('[data-plan-section="kafe"]')!.getAttribute("data-tone")).toBe("soon");
      expect(container.querySelector('[data-plan-venue="park"] [data-plan-section="bar"]')!.getAttribute("data-tone")).toBe("leisure");
    });

    it(`labels and styles a courtyard from its kind, and a reserved space as not built yet (${lang})`, () => {
      const court = Object.entries(house.spaces).find(([, sp]) => sp.kind === "court");
      expect(court, "the house has a courtyard").toBeDefined();
      const shown = show(lang);
      expect(shown.container.querySelector(`[data-space="${court![0]}"] [data-label]`)!.getAttribute("data-label")).toBe(INFO[lang].guide.plan.spaces.court);
      shown.unmount();
      const data = mutate((h) => {
        (h.spaces as Record<string, (typeof h.spaces)[string]>)[court![0]].kind = "reserved";
      });
      const { container } = show(lang, data);
      checkAll(container, lang, data, stationPlan());
      expect(container.querySelector(`[data-space="${court![0]}"]`)!.getAttribute("data-dashed")).toBe("1");
    });

    it(`draws only the house, sized to it, before the station has loaded (${lang})`, () => {
      const { container } = show(lang, PLAN_DATA, null);
      checkAll(container, lang, PLAN_DATA, null);
    });
  }

  it("keeps an icon for every room, venue and section in the data, and no other keyed style", () => {
    for (const k of [...Object.keys(house.rooms), CORRIDOR]) expect(ROOM_ICON[k], k).toBeDefined();
    const st = stationPlan();
    for (const v of st.venues) {
      expect(VENUE_ICON[v.id], v.id).toBeDefined();
      for (const s of v.sections) expect(SECTION_ICON[s.id], s.id).toBeDefined();
    }
    const src = readFileSync(join(here, "../../src/panel/rooms.tsx"), "utf8");
    const maps = ["ROOM_ICON", "VENUE_ICON", "SECTION_ICON", "ITEM_ICON"];
    let rest = src;
    for (const m of maps) {
      const at = rest.indexOf(`export const ${m}`);
      expect(at, m).toBeGreaterThan(-1);
      const end = rest.indexOf("};", at);
      rest = rest.slice(0, at) + rest.slice(end + 2);
    }
    const keys = new Set([...Object.keys(house.rooms), CORRIDOR, ...st.venues.map((v) => v.id), ...st.venues.flatMap((v) => v.sections.map((s) => s.id))]);
    const literals = [...rest.matchAll(/["'`]([\p{L}\p{N}_-]+)["'`]/gu)].map((m) => m[1]).filter((w) => keys.has(w));
    expect(literals).toEqual([]);
  });
});
