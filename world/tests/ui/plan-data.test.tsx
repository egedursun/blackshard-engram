import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "@testing-library/react";
import { Layers } from "lucide-react";
import { describe, expect, it } from "vitest";

import { house, type Box } from "../../src/house";
import { INFO, fill } from "../../src/panel/info-copy";
import { ROOM_ICON, RoomsSection, SECTION_ICON, SPACE_ICON, SPACE_LOOK, TONE, VENUE_ICON, extentDims } from "../../src/panel/rooms";
import { CORRIDOR, PLAN_DATA, bounds, byPurpose, planData, stationFacts, type HouseData, type PlanData } from "../../src/panel/rooms-data";
import { ROOMS as ROOM_NAMES } from "../../src/panel/story";
import { station as liveStation, type Station } from "../../src/station/layout";
import { PLAN_FEATURES, stationPlan, type StationPlan } from "../../src/station/plan";

// The About plan, its legend, stats, room cards and station layer are drawn only from the house and station data:
// every outline, label, tone, dash, icon and furniture silhouette here is read back from the rendered page and compared
// with the data, one to one.
const here = dirname(fileURLToPath(import.meta.url));
const LANGS = ["tr", "en"] as const;
const pts = (x: number, y: number, w: number, h: number) => `${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`;
const boxPts = (b: Box) => pts(b[0], b[1], b[2] - b[0], b[3] - b[1]);


const centre = (b: Box): [number, number] => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const holds = (b: Box, p: Box) => {
  const [x, y] = centre(p);
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
};
const key = (b: Box) => b.join(",");
const sorted = (l: Box[]) => l.map(key).sort();
const drawn = (root: Element | null, sel = "[data-silhouette]") => (root ? [...root.querySelectorAll(sel)].map((e) => e.getAttribute(sel === "[data-silhouette]" ? "data-silhouette" : "data-plan-wall")!).sort() : []);

// The furniture the world draws in each house space, worked out here from the raw data (not from the plan's code):
// a room's items, and every decor piece whose centre its floor holds; the rest is the corridor's.
function houseFurniture(h: HouseData): Map<string, Box[]> {
  const out = new Map<string, Box[]>();
  const add = (k: string, b: Box) => out.set(k, [...(out.get(k) ?? []), b]);
  for (const i of h.items) add(i.room, i.box);
  for (const o of h.obstacles) {
    const [x, y] = centre(o.box);
    const room = Object.entries(h.rooms).find(([, r]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.[0] ?? CORRIDOR;
    add(room, o.box);
  }
  return out;
}

// The same for the station: items, decor, bed end curbs and the lagoon, each in the first section, else the venue, else the street.
function stationFurniture(st: Station): { sections: Map<string, Box[]>; venues: Map<string, Box[]>; streets: Map<string, Box[]>; street: Box[]; walls: Map<string, Box[]> } {
  const streets = new Map<string, Box[]>();
  // The open ground, in the order it claims: crossroads, the airlock (its bridge and rails), then the roads.
  const lock = st.walls.filter((w) => w.kind === "bridge").reduce<Box>((b, w) => [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])], st.airlock.bridge);
  const ground: [string, Box][] = [...st.plazas.map((b, i): [string, Box] => [st.plazas.length > 1 ? `kavsak-${i + 1}` : "kavsak", b]), ["airlock", lock], ...st.bands.map((b): [string, Box] => [b.id, b.box])];
  const sections = new Map<string, Box[]>();
  const venues = new Map<string, Box[]>();
  const walls = new Map<string, Box[]>();
  const street: Box[] = [];
  const feats = (st as unknown as { features?: { kind: string; box: Box }[] }).features ?? [];
  const all = [...st.items.map((i) => i.box), ...st.obstacles.map((o) => o.box), ...st.walls.filter((w) => w.kind === "verge" || w.kind === "water").map((w) => w.box), ...feats.filter((f) => PLAN_FEATURES.includes(f.kind)).map((f) => f.box)];
  for (const b of all) {
    let placed = false;
    for (const v of st.venues) {
      const s = v.sections.find((x) => holds(x.box, b));
      if (s) {
        sections.set(`${v.id}/${s.id}`, [...(sections.get(`${v.id}/${s.id}`) ?? []), b]);
        placed = true;
        break;
      }
    }
    if (placed) continue;
    const v = st.venues.find((x) => holds(x.box, b));
    if (v) {
      venues.set(v.id, [...(venues.get(v.id) ?? []), b]);
      continue;
    }
    const o = ground.find(([, g]) => holds(g, b));
    if (o) streets.set(o[0], [...(streets.get(o[0]) ?? []), b]);
    else street.push(b);
  }
  for (const w of st.walls) if (w.kind === "building") walls.set(w.venue!, [...(walls.get(w.venue!) ?? []), w.box]);
  return { sections, venues, streets, street, walls };
}

function show(lang: (typeof LANGS)[number], data: PlanData = PLAN_DATA, station: StationPlan | null = stationPlan()) {
  const g = INFO[lang].guide;
  return render(<RoomsSection lang={lang} p={g.plan} kicker="" title="" body="" roles={g.rooms} data={data} station={station} />);
}

function roomName(key: string, lang: (typeof LANGS)[number]): string {
  return (ROOM_NAMES as Record<string, Record<string, string> | undefined>)[key]?.[lang] ?? key;
}

function checkAll(c: HTMLElement, lang: (typeof LANGS)[number], data: PlanData, station: StationPlan | null, raw: Station | null = station ? liveStation : null): void {
  const p = INFO[lang].guide.plan;
  const furniture = houseFurniture(data.house);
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
    expect(drawn(g), `${r.key} furniture`).toEqual(sorted(furniture.get(r.key) ?? []));
  }
  expect(drawn(c.querySelector(`[data-plan] [data-plan-room="${CORRIDOR}"]`)), "corridor furniture").toEqual(sorted(furniture.get(CORRIDOR) ?? []));
  // Every silhouette in the house belongs to a space, and every piece of house furniture has one.
  expect([...c.querySelectorAll("[data-plan] [data-plan-room]:not([data-plan-section]):not([data-plan-place]) [data-silhouette]")].length).toBe(data.house.items.length + data.house.obstacles.length);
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
  const places = stationFacts(station);
  expect(c.querySelectorAll("[data-plan] [data-plan-room]").length).toBe(data.facts.filter((f) => f.rect || f.key === CORRIDOR).length + places.length);
  // Room cards.
  for (const r of data.facts) {
    const card = c.querySelector(`[data-room="${r.key}"]`);
    expect(card, `${r.key} card`).not.toBeNull();
    expect(card!.getAttribute("data-purpose"), `${r.key} card purpose`).toBe(r.purpose);
    expect(card!.getAttribute("data-icon"), `${r.key} card icon`).toBe((ROOM_ICON[r.key] ?? Layers).displayName);
  }
  // Venue and section cards, like the rooms'.
  for (const r of places) {
    const card = c.querySelector(`[data-room="${r.key}"]`);
    expect(card, `${r.key} card`).not.toBeNull();
    expect(card!.getAttribute("data-purpose"), `${r.key} card purpose`).toBe(r.purpose);
  }
  // Legend and stats: the venues count in the legend and have a stat of their own.
  const groups = byPurpose([...data.facts, ...places]);
  expect([...c.querySelectorAll("[data-plan-legend] [data-legend]")].map((e) => [e.getAttribute("data-legend"), Number(e.getAttribute("data-count"))])).toEqual(groups.map((g) => [g.purpose, g.rooms.length]));
  const stats = c.querySelector("[data-rooms-stats]")!.textContent!;
  for (const v of [data.stats.rooms, data.stats.items, data.stats.pastimes, data.stats.needs]) expect(stats).toContain(String(v));
  if (places.length) expect(stats).toContain(INFO[lang].guide.plan.stats.venues.label);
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
    // The venue itself (with sections, the ground around them: the café street) and each of its sections.
    const places = [
      { id: v.id, box: v.box, pending: v.pending, el: g!.querySelector(`[data-plan-place="${v.id}"]`), name: p.station.venues[v.id as keyof typeof p.station.venues] ?? v.id, icon: VENUE_ICON[v.id], items: v.items },
      ...v.sections.map((s) => ({ id: s.id, box: s.box, pending: v.pending || s.pending, el: g!.querySelector(`[data-plan-section="${s.id}"]`), name: p.station.sections[s.id as keyof typeof p.station.sections] ?? s.id, icon: SECTION_ICON[s.id], items: s.items })),
    ];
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
      expect(s.el!.getAttribute("aria-label")!.startsWith(`${s.name}, `)).toBe(true);
      expect(s.el!.getAttribute("aria-label")!.endsWith(s.pending ? p.station.soon : p.station.open)).toBe(true);
      expect(drawn(s.el), `${v.id}/${s.id} silhouettes`).toEqual(sorted(s.items));
    }
    expect(drawn(g!, "[data-plan-wall]"), `${v.id} walls`).toEqual(sorted(v.walls));
  }
  // The roads, the crossroads and the airlock: each a place with what stands on it.
  for (const st of station.streets) {
    const el = c.querySelector(`[data-plan-place="yol/${st.id}"]`);
    expect(el, `street ${st.id}`).not.toBeNull();
    expect(el!.getAttribute("data-plan-room")).toBe(`yol/${st.id}`);
    expect(el!.getAttribute("data-tone")).toBe("street");
    expect(el!.querySelector("polygon")!.getAttribute("points"), `${st.id} outline`).toBe(boxPts(st.box));
    expect(drawn(el), `${st.id} silhouettes`).toEqual(sorted(st.items));
  }
  expect(drawn(c.querySelector("[data-plan-street]")), "street furniture").toEqual(sorted(station.street));
  // Against the raw station data, worked out independently: every piece the world draws has its silhouette, in the
  // right place, and nothing else is drawn.
  if (raw) {
    const f = stationFurniture(raw);
    for (const v of raw.venues) {
      const g = c.querySelector(`[data-plan-venue="${v.id}"]`)!;
      for (const s of v.sections) expect(drawn(g.querySelector(`[data-plan-section="${s.id}"]`)), `${v.id}/${s.id} from the data`).toEqual(sorted(f.sections.get(`${v.id}/${s.id}`) ?? []));
      expect(drawn(g.querySelector(`[data-plan-place="${v.id}"]`)), `${v.id} from the data`).toEqual(sorted(f.venues.get(v.id) ?? []));
      expect(drawn(g, "[data-plan-wall]"), `${v.id} walls from the data`).toEqual(sorted(f.walls.get(v.id) ?? []));
    }
    for (const [id, boxes] of f.streets) expect(drawn(c.querySelector(`[data-plan-place="yol/${id}"]`)), `${id} from the data`).toEqual(sorted(boxes));
    expect(drawn(c.querySelector("[data-plan-street]")), "street from the data").toEqual(sorted(f.street));
    const total = raw.items.length + raw.obstacles.length + raw.walls.filter((w) => w.kind === "verge" || w.kind === "water").length + ((raw as unknown as { features?: { kind: string }[] }).features ?? []).filter((x) => PLAN_FEATURES.includes(x.kind)).length;
    expect(c.querySelectorAll("[data-plan-station] [data-silhouette]").length).toBe(total);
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
        venues: st.venues.map((v) => (v.id === "kafe" ? { ...v, pending: true } : v.id === "park" ? { ...v, pending: false, sections: [{ id: "bar", box: [v.box[0], v.box[1], (v.box[0] + v.box[2]) / 2, v.box[3]] as Box, pending: false, items: [], kinds: [], needs: [], pastimes: [] }] } : v)),
      };
      const { container } = show(lang, PLAN_DATA, flipped);
      checkAll(container, lang, PLAN_DATA, flipped, null);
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

    it(`draws a piece of furniture added to a venue, a section or a room, and drops one taken away (${lang})`, () => {
      const st = structuredClone(liveStation) as Station;
      const park = st.venues.find((v) => v.id === "park")!;
      const [px, py] = centre(park.box);
      const added: Box = [px + 6, py + 6, px + 7, py + 6.8];
      st.obstacles.push({ ...st.obstacles.find((o) => o.venue === "park")!, box: added });
      const kafe = st.venues.find((v) => v.id === "kafe")!;
      const section = kafe.sections[0];
      const gone = st.items.find((i) => holds(section.box, i.box))!;
      st.items = st.items.filter((i) => i !== gone);
      const plan = stationPlan(st);
      const data = mutate((h) => {
        const room = Object.keys(h.rooms)[0];
        const r = h.rooms[room];
        h.obstacles.push({ name: "saksi", box: [r.x + 0.2, r.y + 0.2, r.x + 0.6, r.y + 0.6] });
        h.items = h.items.filter((i) => i.id !== h.items.find((x) => x.room === Object.keys(h.rooms)[1])!.id);
      });
      const { container } = show(lang, data, plan);
      checkAll(container, lang, data, plan, st);
      expect(container.querySelector(`[data-plan-venue="park"] [data-silhouette="${added.join(",")}"]`)).not.toBeNull();
      expect(container.querySelector(`[data-plan-section="${section.id}"] [data-silhouette="${gone.box.join(",")}"]`)).toBeNull();
      const room = Object.keys(data.house.rooms)[0];
      const r = data.house.rooms[room];
      expect(container.querySelector(`[data-plan-room="${room}"] [data-silhouette="${[r.x + 0.2, r.y + 0.2, r.x + 0.6, r.y + 0.6].join(",")}"]`)).not.toBeNull();
    });

    it(`draws the corridors' decor from the data: a piece added, one moved along its wall and one taken away (${lang})`, () => {
      // The corridor pieces standing in the corridors (the archery range keeps two corridor benches of its own).
      const corridorPiece = (o: { name: string; box: Box }) => {
        const [x, y] = centre(o.box);
        return o.name.startsWith("koridor ") && !Object.values(house.rooms).some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      };
      const halls = house.obstacles.filter(corridorPiece);
      const stand = halls.find((o) => o.name === "koridor askiligi")!;
      const niche = halls.find((o) => o.name === "koridor nisi")!;
      const moved: Box = [niche.box[0], niche.box[1] + 0.3, niche.box[2], niche.box[3] + 0.3];
      const added: Box = [stand.box[0], stand.box[3] + 0.2, stand.box[2], stand.box[3] + 1.2];
      const { container: before } = show(lang);
      const hall = (c: HTMLElement) => c.querySelector(`[data-plan] [data-plan-room="${CORRIDOR}"]`)!;
      for (const o of halls) expect(hall(before).querySelector(`[data-silhouette="${o.box.join(",")}"]`), `${o.name} ${o.box}`).not.toBeNull();
      const data = mutate((h) => {
        h.obstacles = h.obstacles.filter((o) => o.box.join() !== stand.box.join());
        h.obstacles = h.obstacles.map((o) => (o.box.join() === niche.box.join() ? { ...o, box: moved } : o));
        h.obstacles.push({ name: "koridor kitapligi", box: added });
      });
      const { container } = show(lang, data);
      checkAll(container, lang, data, stationPlan());
      expect(hall(container).querySelector(`[data-silhouette="${stand.box.join(",")}"]`)).toBeNull();
      expect(hall(container).querySelector(`[data-silhouette="${niche.box.join(",")}"]`)).toBeNull();
      expect(hall(container).querySelector(`[data-silhouette="${moved.join(",")}"]`)).not.toBeNull();
      expect(hall(container).querySelector(`[data-silhouette="${added.join(",")}"]`)).not.toBeNull();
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

// Every field of the house and station data the world turns into something on screen is either drawn by the plan or
// listed here with the reason it is not. A new field, wall kind or venue feature kind fails this until it is decided.
const HOUSE_FIELDS = {
  drawn: { rooms: "room outlines, tones, labels", spaces: "open spaces", doors: "gaps in room outlines", walls: "the house outline, room outlines, and walls inside a room", items: "furniture silhouettes", obstacles: "furniture silhouettes", windows: "window strokes" },
  ignored: {
    unit: "metadata",
    origin: "metadata",
    note: "metadata",
    actor_radius: "walking rule, nothing drawn",
    grid: "walking grid, nothing drawn",
    wall_cut_height: "wall height; a floor plan has none",
    door_head: "door height in first person; a floor plan has none",
    views: "view panels high on inner walls; the plan shows the outer windows only",
    skylights: "overhead; a floor plan shows the floor",
  },
};
const STATION_FIELDS = {
  drawn: { hull: "station outline", deck: "station floor", paving: "roads", plazas: "crossings", airlock: "airlock (its bridge; the doors sit at its ends)", venues: "venues, gates, sections, pending dashes", walls: "by kind, below", obstacles: "furniture silhouettes", items: "furniture silhouettes" },
  ignored: {
    unit: "metadata",
    note: "metadata",
    path_w: "metadata (road width)",
    paving_w: "metadata (paving width)",
    site: "the house's own footprint, drawn from the house data",
    house_block: "the house with its deck, drawn from the house data",
    bands: "the roads' extent; their paving and their verges' furniture are drawn",
    details: "floor inlays (the crossing mosaic, the welcome strip)",
    features: "a venue's floor finishes and overhead parts, by kind below",
    lights: "night light, nothing on a floor plan",
    service: "the café robots' rails and the park's running and walking loops",
  },
};
const WALL_KINDS = { far: "station outline", near: "station outline", parapet: "the house's edge", bridge: "the airlock", venue: "venue outline", verge: "drawn with the street furniture", building: "venue walls", water: "the beach lagoon, drawn with the venue's furniture" };
const FEATURE_KINDS = {
  floor: "a floor finish; the venue or section tone covers it",
  door: "a door in a venue's walls, which are drawn",
  awning: "overhead",
  canopy: "overhead",
  fascia: "a sign on a wall",
  blade: "a sign on a wall",
  pass: "the ledge along a kitchen partition, which is drawn",
  pergola: "overhead; its posts are furniture and drawn",
  deck: "a floor finish; the venue tone covers it",
  hole: "the beach's water cut into the station deck (the pool's shell, the lagoon), drawn as the venue's furniture",
  rails: "the pool steps' rails on the coping, drawn as the venue's furniture",
  sunk: "the beach's water; the pool's lanes and the lagoon are drawn",
  steps: "inside the pool, whose lanes are drawn",
  horizon: "the beach's painted sky on the hull glazing, which the station outline draws",
  jetty: "a deck over the lagoon, walkable floor",
  kiosk: "the buffet; its counter and back counter are furniture and drawn",
  pond: "the park pond's water, a floor finish inside the park; the venue tone covers it",
  slot: "a drawing's hanging place on the gallery's wall, which is drawn; its panel is furniture",
  card: "the gallery's 'no works yet' card on a wall, which is drawn",
  work: "a work hung on the gallery's wall; its panel is furniture and drawn",
  pool: "the reflection pool's water inside its coping, which is furniture and drawn",
  pad: "a floor finish under a sculpture; the section tone covers it",
  trail: "the camp's packed-earth paths, a floor finish inside the camp; the venue tone covers it",
};

describe("the About plan leaves out nothing it has not decided to leave out", () => {
  it("draws or names a reason for every field, wall kind and feature kind the world draws", () => {
    const listed = (f: { drawn: object; ignored: object }) => [...Object.keys(f.drawn), ...Object.keys(f.ignored)].sort();
    expect(Object.keys(house).sort()).toEqual(listed(HOUSE_FIELDS));
    expect(Object.keys(liveStation).sort()).toEqual(listed(STATION_FIELDS));
    expect([...new Set(liveStation.walls.map((w) => w.kind))].filter((k) => !(k in WALL_KINDS))).toEqual([]);
    const raw = JSON.parse(readFileSync(join(here, "../../layout/istasyon.json"), "utf8")) as { features: { kind: string }[] };
    expect(Object.keys(raw).sort()).toEqual(listed(STATION_FIELDS));
    expect([...new Set(raw.features.map((f) => f.kind))].filter((k) => !(k in FEATURE_KINDS))).toEqual([]);
  });
});
