import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { IN_PLACE } from "../../src/anim/ekb";
import { copiesOf } from "../../src/anim/spots";
import { angleGap } from "../../src/items/place";
import { pending } from "./pending";
import { SURFACE_EXCEPTIONS } from "./surface-exceptions";
import { useStation } from "../station-setup";

// Station items (the café tables and its WC) are checked like the house's.
useStation();

export const SURFACE = (100 * Math.PI) / 180;

const D = 180 / Math.PI;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

describe("every item an animation works on shows its working face to the camera", () => {
  for (const m of MOVES.filter((x) => x.item && x.item !== IN_PLACE && x.group !== "robot" && x.group !== "general" && (!pick || pick.has(x.id)))) {
    it.skipIf(pending(m.id, "surface"))(`${m.id} works on a face the camera sees at every copy`, () => {
      const problems = copiesOf(m.item!)
        .map((s) => ({ id: s.id, gap: angleGap(s.place.yaw, CAMERA_HEADING) }))
        .filter((x) => x.gap > SURFACE && !SURFACE_EXCEPTIONS[x.id])
        .map((x) => `${x.id} working face turned ${(x.gap * D).toFixed(0)}° away from the camera`);
      expect(problems).toEqual([]);
    });
  }

  it("lists a reason for every exception and only for copies that need one", () => {
    for (const [id, reason] of Object.entries(SURFACE_EXCEPTIONS)) {
      expect(reason.length, id).toBeGreaterThan(20);
      const s = MOVES.flatMap((m) => (m.item && m.item !== IN_PLACE ? copiesOf(m.item) : [])).find((x) => x.id === id);
      expect(s, id).toBeTruthy();
      expect(angleGap(s!.place.yaw, CAMERA_HEADING), id).toBeGreaterThan(SURFACE);
    }
  });
});
