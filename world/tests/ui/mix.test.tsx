import { act, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AudioEngine, setWorldAudio, type AudioHost } from "../../src/audio/engine";
import { CATEGORIES, MIX, MIX_KEY } from "../../src/audio/rules";
import { rig, SETUP, settle, snapshot } from "./rig";

function engine() {
  const e = new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost);
  setWorldAudio(e);
  return e;
}

async function openLook() {
  const r = await rig({ setup: SETUP });
  r.push(snapshot());
  act(() => r.c.openSettings("look"));
  await waitFor(() => expect(document.querySelector("[data-mix]")).not.toBeNull());
  await settle();
  return r;
}

afterEach(() => {
  setWorldAudio(null);
  window.localStorage.removeItem(MIX_KEY);
});

describe("World sound mix in settings", () => {
  it("shows an overall level and one per sound category, all at a medium level by default and ambient music low", async () => {
    engine();
    await openLook();
    const sliders = [...document.querySelectorAll<HTMLInputElement>('[data-mix] input[type="range"]')];
    expect(sliders).toHaveLength(1 + CATEGORIES.length);
    expect(Number(sliders[0].value)).toBe(MIX.master);
    for (const s of sliders.slice(1)) expect(Number(s.value)).toBe(s.getAttribute("aria-label") === "Ortam müziği" ? MIX.start.ambient_music : MIX.category);
    expect(sliders.map((s) => s.getAttribute("aria-label"))).toEqual(["Genel ses", "Konuşma", "Ayak sesleri", "Su", "Makineler", "Robotlar", "Ortam", "Ev yaşamı", "Müzik", "Ortam müziği"]);
  });

  it("applies a level at once, keeps it in this browser and restores the defaults on request", async () => {
    const e = engine();
    await openLook();
    const voice = document.querySelector<HTMLInputElement>('[data-mix] input[aria-label="Konuşma"]')!;
    act(() => {
      fireEvent.change(voice, { target: { value: "0.35" } });
    });
    expect(e.mix().levels.voice).toBe(0.35);
    expect(JSON.parse(window.localStorage.getItem(MIX_KEY)!).levels.voice).toBe(0.35);
    expect(voice.getAttribute("aria-valuetext")).toBe("%35");
    expect(new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost).mix().levels.voice).toBe(0.35);
    const reset = [...document.querySelectorAll<HTMLButtonElement>("[data-mix] button")].find((b) => b.textContent?.includes("Varsayılana dön"))!;
    act(() => reset.click());
    expect(e.mix().levels.voice).toBe(MIX.category);
    expect(Number(voice.value)).toBe(MIX.category);
  });
});
