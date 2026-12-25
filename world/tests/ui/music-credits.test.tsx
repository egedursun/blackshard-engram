import { act, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MUSIC } from "../../src/music/catalogue";
import { GENRE_NAMES } from "../../src/music/genres";
import { INFO } from "../../src/panel/info-copy";
import { COACH_KEY } from "../../src/panel/status";
import { seriousViolations } from "./axe";
import { rig, settle, snapshot } from "./rig";

async function openAbout() {
  localStorage.setItem(COACH_KEY, "1");
  const r = await rig({ signed: true });
  r.push(snapshot());
  await settle();
  await act(async () => {
    fireEvent.click(r.$('[data-action="info"]')!);
  });
  await waitFor(() => expect(document.querySelector("[data-info]")).not.toBeNull());
  await act(async () => {
    fireEvent.click(document.querySelector('[data-sub-tab="about"]')!);
  });
  await settle(2);
  return r;
}

describe("music credits", () => {
  it("sit in About like the Apache notices and list every CC BY track with its title, artist, licence and source", async () => {
    await openAbout();
    const section = document.querySelector<HTMLElement>("[data-info-music]")!;
    expect(section.textContent).toContain(INFO.tr.about.music.title);
    expect(section.querySelector("[data-credit]")).toBeNull();
    await act(async () => {
      fireEvent.click(section.querySelector("[data-music-credits-toggle]")!);
    });
    await waitFor(() => expect(section.querySelector("[data-credit]")).not.toBeNull());
    const shown = new Map([...section.querySelectorAll<HTMLElement>("[data-credit]")].map((li) => [li.dataset.credit!, li]));
    const cited = MUSIC.tracks.filter((t) => t.attribution);
    expect(cited.length).toBeGreaterThan(0);
    for (const t of cited) {
      const li = shown.get(t.id)!;
      expect(li, t.id).toBeTruthy();
      expect(li.textContent).toContain(t.title);
      expect(li.textContent).toContain(t.artist);
      expect(li.textContent).toContain(t.licence);
      const links = [...li.querySelectorAll("a")].map((a) => a.getAttribute("href"));
      expect(links).toEqual([t.licence_url, t.source]);
    }
    expect(shown.size).toBe(MUSIC.tracks.length);
    expect(section.querySelector('[data-credit-group="jazz"]')!.textContent).toContain(GENRE_NAMES.jazz.tr);
    expect(section.querySelector('[data-credit-group="ambient"]')!.textContent).toContain(INFO.tr.about.music.ambient);
    expect(await seriousViolations(section)).toEqual([]);
  });
});
