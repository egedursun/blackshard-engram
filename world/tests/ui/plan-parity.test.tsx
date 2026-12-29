import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ACTIVITIES, NEEDS } from "../../src/names";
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
        const name = r.place!.section ? p.station.sections[r.place!.section as keyof typeof p.station.sections] : p.station.venues[r.place!.venue as keyof typeof p.station.venues];
        expect(panel.textContent, r.key).toContain(name);
        expect(panel.textContent, r.key).toContain(r.place!.pending ? p.station.soon : p.station.open);
        fireEvent.mouseLeave(el);
        const k = c.querySelector(card(r.key))!;
        expect(k.querySelector("h5")!.textContent).toBe(name);
        if (r.items.length) expect(k.querySelector("[data-room-items]")!.textContent).toContain(String(r.placed));
        else expect(k.querySelector("[data-room-empty]")).not.toBeNull();
      }
      unmount();
    }
  });
});
