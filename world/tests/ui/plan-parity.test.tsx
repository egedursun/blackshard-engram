import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import kindsTable from "../../src/protocol/kinds.json";
import { house } from "../../src/house";
import { ACTIVITIES, ITEMS, NEEDS } from "../../src/names";
import { itemIcon, placeRole } from "../../src/panel/rooms";
import { LIFE_RULES, ownedVenues, stationItems, trPossessive } from "../../src/panel/rooms-data";
import { DECOR_NAMES } from "../../src/station/decor-names";
import { station } from "../../src/station/layout";
import { VENUE_ITEMS } from "../../src/station/venue-items";
import { INFO } from "../../src/panel/info-copy";
import { RoomsSection } from "../../src/panel/rooms";
import { PLAN_DATA, stationFacts } from "../../src/panel/rooms-data";
import { stationPlan } from "../../src/station/plan";

// Parity between a house room and every station venue and section on the About plan. For a sample room, the test
// reads everything its plan element and its card are and do: their attributes, the parts they draw, how each part
// changes when the place is "on", and what hovering, leaving, focusing, clicking, pressing Enter and hovering the card
// do. It then requires every venue and section to show exactly the same set. A behaviour added to rooms later makes
// the venues fail here until they have it too.
const LANGS = ["tr", "en"] as const;

function show(lang: (typeof LANGS)[number]) {
  const g = INFO[lang].guide;
  return render(<RoomsSection lang={lang} p={g.plan} kicker="" title="" body="" roles={g.rooms} data={PLAN_DATA} station={stationPlan()} />);
}

const sel = (key: string) => `[data-plan] [data-plan-room="${key}"]`;
const card = (key: string) => `[data-room="${key}"]`;

// What a place's plan element and card are, as a set of names (no values: a venue's tone or size may differ).
function shape(c: HTMLElement, key: string): string[] {
  const out = new Set<string>();
  const el = c.querySelector(sel(key))!;
  for (const a of el.getAttributeNames()) if (!["data-plan-section", "data-plan-place", "data-pending"].includes(a)) out.add(`plan@${a}`);
  for (const cls of ["group", "cursor-pointer", "outline-none"]) if (el.classList.contains(cls)) out.add(`plan.${cls}`);
  if (el.querySelector("[data-label]")) out.add("plan:label");
  if (el.querySelector("[data-silhouette]")) out.add("plan:silhouettes");
  if (el.querySelector(".stroke-ring")) out.add("plan:focus-ring");
  if ([...el.querySelectorAll("polygon, path")].some((p) => p.getAttribute("stroke-width") === "1.25")) out.add("plan:outline");
  const k = c.querySelector(card(key))!;
  for (const a of k.getAttributeNames()) out.add(`card@${a}`);
  for (const part of ["[data-mini-plan]", "[data-room-size]", "h5"]) if (k.querySelector(part)) out.add(`card:${part}`);
  if (k.querySelector("[data-room-empty]") || k.querySelector("[data-room-items]")) out.add("card:items-or-empty");
  return [...out].sort();
}

// What changes when the place is on: fill, outline width, label, silhouettes.
function onState(c: HTMLElement, key: string): Record<string, boolean> {
  const el = c.querySelector(sel(key))!;
  const fillOf = () => el.querySelector("polygon")!.getAttribute("class");
  const widthOf = () => [...el.querySelectorAll("polygon, path")].map((p) => p.getAttribute("stroke-width")).join(",");
  const labelOf = () => el.querySelector("[data-label] text")!.getAttribute("class");
  const silOf = () => el.querySelector("[data-silhouette]")?.getAttribute("class") ?? "";
  const before = { fill: fillOf(), width: widthOf(), label: labelOf(), sil: silOf() };
  fireEvent.mouseEnter(el);
  const after = { fill: fillOf(), width: widthOf(), label: labelOf(), sil: silOf() };
  const out = {
    active: el.getAttribute("data-active") !== null,
    fill: before.fill !== after.fill,
    width: before.width !== after.width,
    label: before.label !== after.label,
    silhouettes: before.sil === "" || before.sil !== after.sil,
    inspector: !!c.querySelector(`[data-plan-inspect="${key}"]`),
    cardOn: c.querySelector(card(key))!.getAttribute("data-active") !== null,
  };
  fireEvent.mouseLeave(el);
  return { ...out, leaves: el.getAttribute("data-active") === null && !c.querySelector(`[data-plan-inspect="${key}"]`) };
}

// What focusing, clicking, Enter and hovering the card do.
function actions(c: HTMLElement, key: string): Record<string, boolean> {
  const el = c.querySelector(sel(key))! as HTMLElement;
  const k = c.querySelector(card(key))! as HTMLElement;
  fireEvent.focus(el);
  const focus = !!c.querySelector(`[data-plan-inspect="${key}"]`);
  fireEvent.blur(el);
  act(() => {
    fireEvent.click(el);
  });
  const click = document.activeElement === k && k.getAttribute("data-active") !== null;
  (document.activeElement as HTMLElement | null)?.blur();
  act(() => {
    fireEvent.keyDown(el, { key: "Enter" });
  });
  const enter = document.activeElement === k;
  fireEvent.mouseEnter(k);
  const cardHover = el.getAttribute("data-active") !== null && !!c.querySelector(`[data-plan-inspect="${key}"]`);
  fireEvent.mouseLeave(k);
  return { focus, click, enter, cardHover, keyboard: el.getAttribute("tabindex") === "0" && el.getAttribute("role") === "button" };
}

describe("venues and sections on the About plan behave exactly like rooms", () => {
  const places = stationFacts(stationPlan());

  it("has station places to check, open and coming soon, whose needs and pastimes are named like a room's", () => {
    expect(places.length).toBeGreaterThan(3);
    expect(places.some((r) => !r.place!.pending)).toBe(true);
    expect(places.some((r) => r.needs.length > 0)).toBe(true);
    for (const r of places) {
      for (const n of r.needs) expect(Object.keys(NEEDS), `${r.key} need ${n}`).toContain(n);
      for (const a of r.pastimes) expect(Object.keys(ACTIVITIES), `${r.key} pastime ${a}`).toContain(a);
    }
  });

  for (const lang of LANGS)
    it(`gives every venue and section a room's plan element, card, "on" state and actions (${lang})`, () => {
      const { container: c } = show(lang);
      const room = "salon";
      const want = { shape: shape(c, room), on: onState(c, room), act: actions(c, room) };
      expect(Object.values(want.on).every(Boolean), JSON.stringify(want.on)).toBe(true);
      expect(Object.values(want.act).every(Boolean), JSON.stringify(want.act)).toBe(true);
      for (const r of places) {
        // A place with no furniture draws no silhouettes; it must still have everything else a room has.
        const got = shape(c, r.key);
        const need = r.place!.silhouettes.length ? want.shape : want.shape.filter((x) => x !== "plan:silhouettes");
        expect(got, r.key).toEqual(need);
        expect(onState(c, r.key), r.key).toEqual(want.on);
        expect(actions(c, r.key), r.key).toEqual(want.act);
      }
    });

  it("names, describes and lists every venue in the side panel and its card from the data, in both languages", () => {
    for (const lang of LANGS) {
      const { container: c, unmount } = show(lang);
      const p = INFO[lang].guide.plan;
      for (const r of places) {
        const el = c.querySelector(sel(r.key))!;
        fireEvent.mouseEnter(el);
        const panel = c.querySelector(`[data-plan-inspect="${r.key}"]`)!;
        const st = r.place!.street;
        const name = st ? (st.kind === "airlock" ? p.station.airlock : p.station.streets.names[st.id]) : r.place!.section ? p.station.sections[r.place!.section as keyof typeof p.station.sections] : p.station.venues[r.place!.venue as keyof typeof p.station.venues];
        expect(name, `${r.key} has a name in the copy`).toBeTruthy();
        expect(panel.textContent, r.key).toContain(name);
        expect(panel.textContent, r.key).toContain(st ? p.station.role.street[st.kind] : r.place!.pending ? p.station.soon : p.station.open);
        fireEvent.mouseLeave(el);
        const k = c.querySelector(card(r.key))!;
        expect(k.querySelector("h5")!.textContent).toBe(name);
        if (r.items.length) expect(k.querySelector("[data-room-items]")!.textContent).toContain(String(r.placed));
        else expect(k.querySelector("[data-room-empty]")).not.toBeNull();
      }
      unmount();
    }
  });

  it("lists on every card, room or venue, exactly the named pieces its plan silhouettes draw", () => {
    const { container: c } = show("en");
    const itemBoxes = new Set([...house.items.map((i) => i.box.join(",")), ...station.items.map((i) => i.box.join(",")), ...station.obstacles.map((o) => o.box.join(","))]);
    const named = (key: string) => [...c.querySelector(sel(key))!.querySelectorAll("[data-silhouette]")].filter((e) => itemBoxes.has(e.getAttribute("data-silhouette")!)).length;
    const shown = (key: string) => {
      const items = c.querySelector(`${card(key)} [data-room-items]`);
      return items ? Number(items.querySelector("p span")!.textContent) : 0;
    };
    for (const r of [...PLAN_DATA.facts.filter((f) => f.rect), ...places]) expect(shown(r.key), r.key).toBe(named(r.key));
  });

  it("gives every piece a room card lists an icon of its own, not the default square", () => {
    for (const r of PLAN_DATA.facts) for (const i of r.items) expect(itemIcon(i.kind), `${r.key}: ${i.kind} icon`).toBeDefined();
  });

  it("names every piece a venue lists in both languages and gives it an icon of its own", () => {
    for (const r of places)
      for (const i of r.items) {
        expect(itemIcon(i.kind), `${r.key}: ${i.kind} icon`).toBeDefined();
        if (i.kind.startsWith("decor:")) for (const lang of LANGS) expect(DECOR_NAMES[i.kind.slice(6)]?.[lang], `${r.key}: ${i.kind} ${lang}`).toBeTruthy();
        else for (const lang of LANGS) expect((ITEMS as Record<string, Record<string, string>>)[i.kind]?.[lang], `${r.key}: ${i.kind} ${lang}`).toBeTruthy();
      }
  });

  it("lists every need and pastime the server offers in each venue: those whose item stands there and those its kit plays", () => {
    type Kind = { name: string; table: string; item: string; moves: string[] };
    for (const r of places.filter((x) => !x.place!.pending)) {
      const items = r.items.filter((i) => !i.kind.startsWith("decor:")).map((i) => i.kind);
      const kits = [...new Set(items.map((k) => VENUE_ITEMS[k]).filter(Boolean))];
      const offered = (kindsTable as { kinds: Kind[] }).kinds.filter((k) => items.includes(k.item) || k.moves.some((m) => kits.some((kit) => new RegExp(`(^|\\.)${kit}_`).test(m))));
      const needs = offered.filter((k) => k.table === "need").map((k) => LIFE_RULES.find(([a]) => a === k.name)?.[1] ?? k.name);
      const pastimes = offered.filter((k) => k.table === "pastime").map((k) => k.name);
      for (const n of needs) expect(r.needs, `${r.key} need ${n}`).toContain(n);
      for (const a of pastimes) expect(r.pastimes, `${r.key} pastime ${a}`).toContain(a);
    }
    const park = places.find((x) => x.key === "park");
    expect(park).toBeDefined();
    expect(park!.pastimes.length).toBeGreaterThanOrEqual(10);
    // The owner's decision: in the park, the buffet's thermos meets thirst, as its picnic meets hunger.
    expect(park!.needs).toEqual(expect.arrayContaining(["hunger", "thirst"]));
    // The camp: hunger from the grill and the trout, thirst from the cooler, sleep in the tent, and its fire, guitar,
    // hammock and cezve.
    const kamp = places.find((x) => x.key === "kamp");
    expect(kamp).toBeDefined();
    expect(kamp!.place!.pending).toBe(false);
    expect(kamp!.pastimes).toEqual(expect.arrayContaining(["kamp_marshmallow", "kamp_guitar", "kamp_hammock", "turkish_coffee"]));
    const sleep = LIFE_RULES.find(([act]) => act === "sleep")?.[1] ?? "sleep";
    expect(kamp!.needs).toEqual(expect.arrayContaining(["hunger", "thirst", sleep]));
    // The camp stove brews both coffees in the cezve (server kamp::COFFEE_KINDS): coffee and Turkish coffee.
    expect(kamp!.pastimes.filter((x) => x === "coffee" || x === "turkish_coffee").sort()).toEqual(["coffee", "turkish_coffee"]);
  });

  it("gives every venue one short role sentence, like a room's, and keeps the full list in the Here section", () => {
    for (const lang of LANGS) {
      const g = INFO[lang].guide;
      const longestRoom = Math.max(...Object.values(g.rooms).map((r) => r.length));
      for (const r of places) {
        const role = placeRole(r, lang, g.plan, g.rooms);
        expect(role.length, `${lang} ${r.key}: ${role}`).toBeLessThanOrEqual(Math.max(longestRoom, 70));
        if (!r.place!.pending) expect(role, `${lang} ${r.key}: what it is for`).toContain(" · ");
        for (const a of r.pastimes) expect(role, `${lang} ${r.key}`).not.toContain((ACTIVITIES as Record<string, Record<string, string>>)[a][lang]);
      }
    }
  });

  it("lets nothing drawn outdoors catch the pointer unless it hovers, focuses and opens like a room", () => {
    const { container: c } = show("en");
    const station = c.querySelector("[data-plan-station]")!;
    const passive = (e: Element) => {
      for (let x: Element | null = e; x && x !== station.parentElement; x = x.parentElement) if ((x.getAttribute("class") ?? "").split(/\s+/).includes("pointer-events-none")) return true;
      return false;
    };
    const bad: string[] = [];
    for (const e of station.querySelectorAll("rect, polygon")) {
      const place = e.closest("[data-plan-room]");
      if (place) {
        // A place answers as a room does: hover, focus, click and Enter.
        if (place.getAttribute("role") !== "button" || place.getAttribute("tabindex") !== "0") bad.push(`${place.getAttribute("data-plan-room")}: not a button`);
      } else if (!passive(e)) bad.push(`${e.tagName} ${[...e.attributes].map((a) => `${a.name}=${a.value}`).join(" ").slice(0, 120)}`);
    }
    expect(bad.slice(0, 10)).toEqual([]);
    // Every piece of street furniture and planting is listed by a place: nothing is left on the bare street.
    expect(c.querySelectorAll("[data-plan-street] [data-silhouette]").length).toBe(0);
    for (const kind of ["road", "crossing", "airlock"]) expect(places.some((r) => r.place!.street?.kind === kind), kind).toBe(true);
    // A crossroads or the airlock lies on a road: it is drawn after the roads, so it answers the pointer there.
    const order = [...station.querySelectorAll("[data-plan-room^='yol/']")].map((e) => e.getAttribute("data-plan-room")!);
    const lastRoad = Math.max(...places.filter((r) => r.place!.street?.kind === "road").map((r) => order.indexOf(r.key)));
    for (const r of places.filter((x) => x.place!.street && x.place!.street.kind !== "road")) expect(order.indexOf(r.key), r.key).toBeGreaterThan(lastRoad);
  });

  it("counts the station in the figures: the owner's seven venues, its items, and its places for pastimes and needs", () => {
    const st = stationPlan();
    const venues = ownedVenues(st);
    expect(venues.map((v) => v.id).sort()).toEqual(["bar", "galeri", "kafe", "kamp", "park", "plaj", "restoran"]);
    expect(["7'si", "6'sı", "3'ü", "1'i", "9'u", "10'u", "40'ı", "20'si"].map((x) => x)).toEqual([7, 6, 3, 1, 9, 10, 40, 20].map(trPossessive));
    for (const lang of LANGS) {
      const { container: c, unmount } = show(lang);
      const stats = c.querySelector("[data-rooms-stats]")!.textContent!;
      const p = INFO[lang].guide.plan;
      expect(stats).toContain(p.stats.venues.label + String(venues.length));
      const open = venues.filter((v) => v.open).length;
      expect(stats).toContain(p.stats.venues.caption.replace("{n}", lang === "tr" ? trPossessive(open) : String(open)));
      const outdoor = stationItems(places);
      expect(outdoor).toBe(station.items.length);
      expect(stats).toContain(String(PLAN_DATA.stats.items + outdoor));
      unmount();
    }
  });
});

