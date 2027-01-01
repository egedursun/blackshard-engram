import { describe, expect, it } from "vitest";
import { MOVES } from "../../src/anim/kits";
import { bodiesFor, itemsFor } from "./harness";
import { ENCLOSED } from "./pending";
import { FACE_PHASES } from "./face-phases";
import { VIEW, seen } from "./view";
import { inSlice, type Slice } from "./slice";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
// The item and phase gates of the face, split from faces.test.ts (the face to the live camera). Split into 2 slices
// (faces-view.1.test.ts and faces-view.2.test.ts, every other move) so no CI shard holds a file over about ten minutes;
// the phase gate is not per move and runs in the first.
const list = MOVES.filter((m) => m.group !== "robot" && !ENCLOSED.has(m.id) && (!pick || pick.has(m.id)));

export function suite(slice?: Slice): void {
  describe("the item a character works never hides the head and torso from the live camera", () => {
    for (const m of inSlice(list.filter((x) => x.item && x.group !== "general"), slice)) {
      it(`${m.id} stays in view at every copy`, () => {
        const problems: string[] = [];
        for (const item of itemsFor(m)) {
          if (!item) continue;
          const s = seen(m, item, bodiesFor(m)[0], true);
          if (s.frames && s.hidden / s.frames > VIEW.hidden) problems.push(`${item}: head and torso hidden behind the item in ${s.hidden} of ${s.frames} loop frames`);
        }
        expect(problems).toEqual([]);
      });
    }
  });

  if (!slice || slice.index === 1) {
    describe("a face turned away for part of a loop is a reasoned phase of one move", () => {
      it("lists a reason and a real part of the loop for every phase exception", () => {
        for (const [id, p] of Object.entries(FACE_PHASES)) {
          const m = MOVES.find((x) => x.id === id);
          expect(m, id).toBeTruthy();
          expect(p.reason.length, id).toBeGreaterThan(20);
          const ts = Array.from({ length: Math.ceil(m!.loop * VIEW.fps) }, (_, i) => i / VIEW.fps);
          const share = ts.filter((t) => p.during(t)).length / ts.length;
          expect(share, id).toBeGreaterThan(0);
          expect(share, id).toBeLessThan(1);
        }
      });
    });
  }
}
