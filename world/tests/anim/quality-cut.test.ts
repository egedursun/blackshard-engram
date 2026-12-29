import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { move } from "../../src/anim/kits";
import { NO_SEE_THROUGH } from "../../src/station/seethrough";
import { itemsFor } from "./harness";
import { QUALITY, quality } from "./quality";

// The face rule sees what the screen shows: on the station floor, the station's see-through cut (seethrough.ts, the
// same rule the shader runs) thins what stands between the camera and the engram, so the engram asleep in a closed
// tent shows its face through the tent's near flysheet. Nothing else is let through: the same tent drawn as a
// backdrop that must never be cut (noSeeThrough, with materials of its own) hides the face, and so does a house
// enclosure, off the station floor, as before.
const hidden = (q: ReturnType<typeof quality>) => q.frames > 0 && q.occluded / q.frames > QUALITY.face;

describe("the face rule and the station's see-through cut", () => {
  it("sees the face of the engram asleep in a tent, through the cut", () => {
    const m = move("kamp_sleep");
    expect(hidden(quality(m, itemsFor(m)[0], "male"))).toBe(false);
  });

  it("does not see it when the same tent is never cut (noSeeThrough, its own materials)", () => {
    const m = move("kamp_sleep");
    const q = quality(m, itemsFor(m)[0], "male", null, (live) =>
      live.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const own = (mesh.material as THREE.Material).clone();
        own.userData = {};
        mesh.material = own;
        mesh.userData[NO_SEE_THROUGH] = true;
      }),
    );
    expect(hidden(q)).toBe(true);
  });

  it("still finds a house enclosure hiding the face (the shower, off the station floor)", () => {
    const m = move("shower");
    expect(hidden(quality(m, itemsFor(m)[0], "male"))).toBe(true);
  });
});
