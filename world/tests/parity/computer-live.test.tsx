import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { ComputerLive as BlackshardLive } from "@/components/chat/computer-live";
import { ComputerLive } from "../../src/ui/chat/computer-live";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { shape } from "./side";

const ignore = (name: string) => name.startsWith("data-");
const FRAME = "data:image/png;base64,iVBORw0KGgo=";

afterEach(() => {
  setDeviceLanguage("en");
  setLanguage("en");
});

function both(lang: Lang, action: string) {
  setDeviceLanguage(lang);
  setLanguage(lang);
  const stops = { blackshard: vi.fn(), world: vi.fn() };
  const b = render(<BlackshardLive frame={{ sessionId: "s", image: FRAME, action } as never} name="Lumen" onStop={stops.blackshard} />);
  const w = render(
    <LangContext.Provider value={lang}>
      <ComputerLive name="Lumen" action={action} image={FRAME} onStop={stops.world} />
    </LangContext.Provider>,
  );
  return { b: b.container.firstElementChild!, w: w.container.firstElementChild!, stops };
}

describe("the live computer strip looks and works the same in World's chat as in BlackShard's", () => {
  for (const lang of ["en", "tr"] as const)
    for (const action of ["left_click", "type", "screenshot", "scroll"])
      it(`${action}, in ${lang === "en" ? "English" : "Turkish"}`, () => {
        const { b, w } = both(lang, action);
        expect(shape(w, ignore).join("\n")).toBe(shape(b, ignore).join("\n"));
      });

  it("stop stops", async () => {
    const { b, w, stops } = both("en", "left_click");
    await act(async () => fireEvent.click(b.querySelector("button")!));
    await act(async () => fireEvent.click(w.querySelector("button")!));
    expect(stops.blackshard).toHaveBeenCalledTimes(1);
    expect(stops.world).toHaveBeenCalledTimes(1);
  });
});
