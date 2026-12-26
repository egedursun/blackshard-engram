import { describe, expect, it } from "vitest";

import { buttonsWidth, foldFor, FOLD_FRAME_PX, naturalWidth } from "../../src/ui/header-fold";

describe("the world header folds its buttons before it cuts the brand or the connection", () => {
  it("keeps every button while the title fits, then folds the small ones, then settings and activity", () => {
    const text = 190;
    const wide = FOLD_FRAME_PX + buttonsWidth(0, true, true) + text;
    expect(foldFor(wide, text, true, true)).toBe(0);
    expect(foldFor(wide - 1, text, true, true)).toBe(1);
    expect(foldFor(FOLD_FRAME_PX + buttonsWidth(1, true, true) + text - 1, text, true, true)).toBe(2);
    expect(foldFor(380, text, true, true)).toBe(2);
    expect(foldFor(480, text, true, true)).toBe(1);
    expect(foldFor(470, 0, true, true)).toBe(1);
    expect(foldFor(0, text, true, true)).toBe(0);
  });

  it("counts only the buttons that are there", () => {
    expect(buttonsWidth(2, true, true)).toBe(32);
    expect(buttonsWidth(1, false, true)).toBeLessThan(buttonsWidth(1, true, true));
    expect(buttonsWidth(0, true, true)).toBeGreaterThan(buttonsWidth(1, true, true));
  });

  it("counts the games button with activity, so the header folds before the name is cut", () => {
    const text = 190;
    expect(buttonsWidth(0, true, true, 1)).toBe(buttonsWidth(0, true, true) + 32 + 6);
    expect(buttonsWidth(2, true, true, 1)).toBe(32);
    const fits = FOLD_FRAME_PX + buttonsWidth(0, true, true) + text;
    expect(foldFor(fits, text, true, true)).toBe(0);
    expect(foldFor(fits, text, true, true, 1)).toBe(1);
  });

  it("measures a title by its text, not by the room it was given, so a wide header unfolds again", () => {
    let content = 154.4;
    const doc = {
      defaultView: { getComputedStyle: () => ({ display: "block" }) },
      createRange: () => ({ selectNodeContents: () => {}, getBoundingClientRect: () => ({ width: content }) }),
    };
    const title = { ownerDocument: doc, scrollWidth: 361 } as unknown as HTMLElement;
    expect(naturalWidth(title)).toBe(155);
    content = 0;
    expect(naturalWidth(title)).toBe(361);
  });
});
