import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PackState, Poll } from "../../src/audio/pack";
import { ControllerContext } from "../../src/panel/hooks";
import { MusicField } from "../../src/panel/mix";
import { rig } from "./rig";

describe("the music download line", () => {
  it("shows the progress in the music settings in Turkish and English, then goes away once the music is in", async () => {
    for (const [lang, label, amount] of [
      ["tr", "Müzik indiriliyor", "%42 · 184 MB / 439 MB"],
      ["en", "Downloading music", "42% · 184 MB / 439 MB"],
    ] as const) {
      let report: (state: PackState | null) => void = () => undefined;
      const poll: Poll = (on) => {
        report = on;
        return () => undefined;
      };
      const r = await rig();
      if (lang === "en") act(() => r.c.setLang("en", false));
      const box = render(
        <ControllerContext.Provider value={r.c}>
          <MusicField poll={poll} />
        </ControllerContext.Provider>,
      ).container;
      expect(box.querySelector("[data-music-downloading]")).toBeNull();
      act(() => report({ percent: 42, bytes: 184 * 1024 * 1024, total: 439 * 1024 * 1024 }));
      const line = box.querySelector("[data-music] [data-music-downloading]")!;
      expect(line.textContent).toContain(label);
      expect(line.querySelector("[data-music-downloading-amount]")!.textContent).toBe(amount);
      expect(line.querySelector("[data-slot=progress]")!.getAttribute("aria-valuenow")).toBe("42");
      act(() => report(null));
      expect(box.querySelector("[data-music-downloading]")).toBeNull();
    }
  });
});
