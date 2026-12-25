import { act, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AudioEngine, setWorldAudio, type AudioHost } from "../../src/audio/engine";
import { MIX, MIX_KEY, MUSIC_KEY } from "../../src/audio/rules";
import { STRINGS } from "../../src/panel/strings";
import { seriousViolations } from "./axe";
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
  await waitFor(() => expect(document.querySelector("[data-music]")).not.toBeNull());
  await settle();
  return r;
}

afterEach(() => {
  setWorldAudio(null);
  window.localStorage.removeItem(MIX_KEY);
  window.localStorage.removeItem(MUSIC_KEY);
});

function switchFor(label: string): HTMLButtonElement {
  const row = [...document.querySelectorAll<HTMLElement>("[data-music] [data-toggle-row]")].find((r) => r.textContent?.includes(label))!;
  return row.querySelector<HTMLButtonElement>('[role="switch"]')!;
}

describe("music in settings", () => {
  it("has the ambient music and background switches, both on, beside the mix that gains Müzik and Ortam müziği", async () => {
    engine();
    await openLook();
    expect(switchFor(STRINGS.musicAmbient.tr).getAttribute("aria-checked")).toBe("true");
    expect(switchFor(STRINGS.musicBackground.tr).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[data-music]")!.textContent).toContain("Arka planda müzik çalsın");
    const music = document.querySelector<HTMLInputElement>('[data-mix] input[aria-label="Müzik"]')!;
    const ambient = document.querySelector<HTMLInputElement>('[data-mix] input[aria-label="Ortam müziği"]')!;
    expect(Number(music.value)).toBe(MIX.category);
    expect(Number(ambient.value)).toBe(MIX.start.ambient_music);
    expect(await seriousViolations(document.querySelector("[data-music]")!)).toEqual([]);
  });

  it("turns each switch off at once and keeps the choice in this browser", async () => {
    const e = engine();
    await openLook();
    act(() => {
      fireEvent.click(switchFor(STRINGS.musicAmbient.tr));
    });
    expect(e.musicPrefs().ambient).toBe(false);
    act(() => {
      fireEvent.click(switchFor(STRINGS.musicBackground.tr));
    });
    expect(e.musicPrefs().background).toBe(false);
    expect(JSON.parse(window.localStorage.getItem(MUSIC_KEY)!)).toEqual({ ambient: false, background: false });
    expect(new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost).musicPrefs()).toEqual({ ambient: false, background: false });
    expect(switchFor(STRINGS.musicAmbient.tr).getAttribute("aria-checked")).toBe("false");
  });

  it("says the same things in Turkish and English, speaking to the person as sen", () => {
    for (const key of ["mixMusic", "mixAmbientMusic", "musicTitle", "musicHint", "musicAmbient", "musicAmbientHint", "musicBackground", "musicBackgroundHint"] as const) {
      expect(STRINGS[key].tr.length, key).toBeGreaterThan(0);
      expect(STRINGS[key].en.length, key).toBeGreaterThan(0);
      expect(STRINGS[key].tr, key).not.toMatch(/\b(siz|sizin|duyarsınız|bakınız)\b/i);
    }
    expect(STRINGS.musicHint.tr).toContain("duyarsın");
  });
});
