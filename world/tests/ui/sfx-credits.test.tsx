import { act, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { INFO } from "../../src/panel/info-copy";
import { COACH_KEY } from "../../src/panel/status";
import { CREDIT_GROUPS, SFX_CATALOGUE, shownTitle } from "../../src/sfx/catalogue";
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

describe("sound effect credits", () => {
  it("sit in About beside the music credits and list every sound with its title, maker, licence and source", async () => {
    await openAbout();
    const music = document.querySelector<HTMLElement>("[data-info-music]")!;
    const section = document.querySelector<HTMLElement>("[data-info-sfx]")!;
    expect(music.nextElementSibling).toBe(section);
    expect(section.textContent).toContain(INFO.tr.about.sfx.title);
    expect(section.querySelector("[data-sfx-credit]")).toBeNull();
    await act(async () => {
      fireEvent.click(section.querySelector("[data-disclosure] > button")!);
    });
    await waitFor(() => expect(section.querySelector("[data-sfx-credit]")).not.toBeNull());
    const rows = [...section.querySelectorAll<HTMLElement>("[data-sfx-credit]")];
    const shown = new Map(rows.flatMap((li) => li.dataset.sfxCredit!.split(" ").map((id) => [id, li] as const)));
    expect(shown.size).toBe(SFX_CATALOGUE.sounds.length);
    expect(rows.length).toBe(new Set(SFX_CATALOGUE.sounds.map((s) => `${s.category}|${s.source}|${s.title}`)).size);
    for (const s of SFX_CATALOGUE.sounds) {
      const li = shown.get(s.id)!;
      expect(li, s.id).toBeTruthy();
      expect(li.textContent).toContain(shownTitle(s.title));
      expect(li.textContent).not.toMatch(/\.(wav|flac|mp3|ogg|aiff?)\b/i);
      expect(li.textContent).toContain(s.author);
      expect(li.textContent).toContain(s.licence);
      const links = [...li.querySelectorAll("a")].map((a) => a.getAttribute("href"));
      expect(links).toEqual(s.source.startsWith("https://") ? [s.licence_url, s.source] : [s.licence_url]);
    }
    for (const c of CREDIT_GROUPS.filter((g) => SFX_CATALOGUE.sounds.some((s) => s.category === g))) expect(section.querySelector(`[data-sfx-group="${c}"]`)!.textContent, c).toContain(INFO.tr.about.sfx.groups[c]);
    expect(await seriousViolations(section)).toEqual([]);
  });

  it("says the same in English and Turkish, with every category named in both", () => {
    for (const lang of ["tr", "en"] as const) {
      const c = INFO[lang].about.sfx;
      for (const k of ["title", "body", "show", "hide", "loading", "source", "count"] as const) expect(c[k].trim().length, `${lang} ${k}`).toBeGreaterThan(0);
      for (const g of CREDIT_GROUPS) expect(c.groups[g].trim().length, `${lang} ${g}`).toBeGreaterThan(0);
    }
    expect(INFO.tr.about.sfx.title).not.toBe(INFO.en.about.sfx.title);
  });

  it("drops the file extension from every recording a cue is arranged from", () => {
    expect(shownTitle("KSHarp_F4_mf.wav + KSHarp_A4_mf.wav")).toBe("KSHarp_F4_mf + KSHarp_A4_mf");
    expect(shownTitle("Chess_foley_1.mp3")).toBe("Chess_foley_1");
  });
});
