import { render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { INFO } from "../../src/panel/info-copy";
import { Plan } from "../../src/panel/rooms";
import { station } from "../../src/station/layout";

describe("the house map shows the station around the house", () => {
  for (const lang of ["tr", "en"] as const)
    it(`draws the airlock, the roads and every venue with its gate, named in ${lang}`, async () => {
      const p = INFO[lang].guide.plan;
      const { container } = render(<Plan lang={lang} p={p} active={null} onActive={() => {}} onOpen={() => {}} />);
      await waitFor(() => expect(container.querySelector("[data-plan-station]")).not.toBeNull());
      expect(container.querySelector("[data-plan-airlock]")).not.toBeNull();
      const venues = [...container.querySelectorAll("[data-plan-venue]")];
      expect(venues.map((v) => v.getAttribute("data-plan-venue")).sort()).toEqual(station.venues.map((v) => v.id).sort());
      for (const v of venues) {
        const id = v.getAttribute("data-plan-venue") as keyof typeof p.station.venues;
        expect(v.getAttribute("aria-label")).toContain(p.station.venues[id]);
        expect(v.querySelectorAll("rect").length).toBeGreaterThanOrEqual(1);
      }
      const [x, y, w, h] = container.querySelector("svg[data-plan]")!.getAttribute("viewBox")!.split(" ").map(Number);
      expect(x).toBeLessThanOrEqual(station.hull[0]);
      expect(y).toBeLessThanOrEqual(station.hull[1]);
      expect(x + w).toBeGreaterThanOrEqual(station.hull[2]);
      expect(y + h).toBeGreaterThanOrEqual(station.hull[3]);
    });
});
