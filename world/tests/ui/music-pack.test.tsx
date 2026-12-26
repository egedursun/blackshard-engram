import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MusicPack } from "../../src/audio/pack";
import { ControllerContext } from "../../src/panel/hooks";
import { MusicField } from "../../src/panel/mix";
import { rig, settle } from "./rig";

function held(answers: unknown[]) {
  const timers: (() => void)[] = [];
  const pack = new MusicPack(
    () => Promise.resolve(answers.shift() ?? null),
    (run) => void timers.push(run),
  );
  return { pack, next: () => timers.shift()?.() };
}

async function field(lang: "tr" | "en", pack: MusicPack) {
  const r = await rig();
  if (lang === "en") act(() => r.c.setLang("en", false));
  const view = render(
    <ControllerContext.Provider value={r.c}>
      <MusicField pack={pack} />
    </ControllerContext.Provider>,
  );
  return view.container;
}

describe("the music download line", () => {
  it("shows the progress in the music settings in Turkish and English, then goes away once the music is in", async () => {
    for (const [lang, line] of [
      ["tr", "Müzik indiriliyor… %42"],
      ["en", "Downloading music… 42%"],
    ] as const) {
      const { pack, next } = held([{ ready: false, percent: 42 }, { ready: true }]);
      const box = await field(lang, pack);
      expect(box.querySelector("[data-music-downloading]")).toBeNull();
      await act(async () => {
        pack.start();
        await settle();
      });
      expect(box.querySelector("[data-music] [data-music-downloading]")!.textContent).toBe(line);
      await act(async () => {
        next();
        await settle();
      });
      expect(box.querySelector("[data-music-downloading]")).toBeNull();
    }
  });
});
