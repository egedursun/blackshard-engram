import { describe, expect, it } from "vitest";
import { CEZVE } from "../../src/fx/props/terrace";
import { POTS } from "../../src/fx/props/vessel-round";
import { radiusOn } from "../../src/fx/props/vessels";
import { TERRACE_ITEMS } from "../../src/items/terrace";
import { CEZVE_LIP, cezveHandleEnd } from "../../src/anim/kits/terrace/cezve";

/**
 * The sand stove's cezve (the owner's report, 1 Jan 2027: "the cezve looks odd in the sand"): the vessel library's
 * turned pot, seated upright in the sand to a natural depth, never through the tray's floor, its long handle leaving
 * the wall and rising clear of the sand, its coffee's line under the lip.
 */
describe("the cezve in the sand stove", () => {
  const Q = TERRACE_ITEMS.stove;
  const d = POTS.cezve;
  const sandTop = Q.tray.sand;
  const floor = 0.012;

  it("sits a little way into the sand and, brewing, about a third of its height, never through the tray's floor", () => {
    expect(Q.sink).toBeGreaterThan(0.005);
    const brewing = Q.sink + Q.bury;
    expect(brewing / d.h).toBeGreaterThan(0.25);
    expect(brewing / d.h).toBeLessThan(0.45);
    expect(sandTop - brewing).toBeGreaterThan(floor);
    expect(Q.tray.rim).toBeGreaterThan(sandTop);
  });

  it("is the library's pot, its handle leaving the wall and rising clear of the sand however deep it is pushed", () => {
    expect(CEZVE.len).toBeGreaterThan(d.h * 1.5);
    const wall = radiusOn(d.waist, CEZVE.root[1]);
    expect(CEZVE.root[2]).toBeLessThan(wall);
    expect(wall - CEZVE.root[2]).toBeLessThan(0.002);
    expect(CEZVE.root[1] - (Q.sink + Q.bury)).toBeGreaterThan(0.015);
    expect(cezveHandleEnd()[1]).toBeGreaterThan(CEZVE.root[1]);
  });

  it("pours from its lip on the far side from the handle, the coffee's line under the lip", () => {
    expect(CEZVE_LIP[1]).toBe(d.h);
    expect(CEZVE_LIP[2]).toBeLessThan(-d.rim);
    expect(d.fill).toBeLessThan(1);
  });
});
