import { describe, expect, it } from "vitest";

import { AIRLOCK } from "../../src/sfx/rules";
import { SFX_CATALOGUE } from "../../src/sfx/catalogue";
import { station } from "../../src/station/layout";
import { sfxRig, warm } from "./fake";

describe("the station airlock's sound", () => {
  it("uses shipped CC0 sounds", () => {
    for (const id of [AIRLOCK.open, AIRLOCK.close, AIRLOCK.hiss]) {
      const s = SFX_CATALOGUE.sounds.find((x) => x.id === id);
      expect(s, id).toBeDefined();
    }
  });

  it("opens with a door sound and a pressure hiss, and seals the same way, once per movement of each door", async () => {
    const r = sfxRig();
    await warm(r.bank, [AIRLOCK.open, AIRLOCK.close, AIRLOCK.hiss]);
    const d = station.airlock.door;
    const centres = [{ x: (d[0] + d[2]) / 2, y: d[3] }, { x: station.airlock.x, y: station.airlock.outer[1] }];
    r.engine.listen(centres[0].x, centres[0].y, 10);
    for (const v of [0, 0, 0.1, 0.5, 1, 1, 0.6, 0.2, 0, 0]) r.director.airlock([v, 0], centres);
    expect(r.played().filter((id) => id === AIRLOCK.open)).toHaveLength(1);
    expect(r.played().filter((id) => id === AIRLOCK.close)).toHaveLength(1);
    expect(r.played().filter((id) => id === AIRLOCK.hiss)).toHaveLength(2);
  });
});
