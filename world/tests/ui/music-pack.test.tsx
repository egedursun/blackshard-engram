import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Poll } from "../../src/audio/pack";
import { ControllerContext } from "../../src/panel/hooks";
import { MusicField } from "../../src/panel/mix";
import { rig } from "./rig";

describe("the music download line", () => {
  it("shows the progress in the music settings in Turkish and English, then goes away once the music is in", async () => {
    for (const [lang, line] of [
      ["tr", "Müzik indiriliyor… %42"],
      ["en", "Downloading music… 42%"],
    ] as const) {
      let report: (percent: number | null) => void = () => undefined;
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
      act(() => report(42));
      expect(box.querySelector("[data-music] [data-music-downloading]")!.textContent).toBe(line);
      act(() => report(null));
      expect(box.querySelector("[data-music-downloading]")).toBeNull();
    }
  });
});
