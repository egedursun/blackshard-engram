import { expect, test } from "@playwright/test";

import { t } from "../src/panel/strings";
import { info } from "./world";

const SIZES: [number, number][] = [
  [1600, 900],
  [1040, 700],
];
const STEP_PX = 12;

for (const [width, height] of SIZES) {
  for (const lang of ["tr", "en"] as const) {
    test(`the open conversation list covers the whole chat at ${width}×${height} in ${lang}: nothing under it is visible or hittable`, async ({ browser }) => {
      const world = info();
      const context = await browser.newContext({ viewport: { width, height }, locale: lang === "tr" ? "tr-TR" : "en-GB" });
      await context.addInitScript((l) => {
        localStorage.setItem("engram-world-lang", l);
        localStorage.setItem("engram-world-coach-seen", "1");
      }, lang);
      const page = await context.newPage();
      await page.goto(`${world.world}/?quality=low`);
      await page.locator("form[data-login]").waitFor({ timeout: 180_000 });
      await page.locator("#login-key").fill(world.key);
      await page.locator("form[data-login] button[type=submit]").click();
      await expect(page.locator("[data-composer] textarea")).toBeVisible();
      const chat = page.locator(`section[aria-label="${t(lang, "conversation")}"]`);
      await page.locator("[data-conversation-header]").getByRole("button", { name: t(lang, "showList") }).click();
      await page.mouse.move(0, 0);
      const overlay = page.locator("[data-list-overlay][data-open]");
      await expect(overlay.locator("[data-list]")).toBeVisible();
      await page.waitForTimeout(400);
      const cover = (await overlay.boundingBox())!;
      const under = (await chat.boundingBox())!;
      expect(cover.x).toBeLessThanOrEqual(under.x);
      expect(cover.y).toBeLessThanOrEqual(under.y);
      expect(cover.x + cover.width).toBeGreaterThanOrEqual(under.x + under.width);
      expect(cover.y + cover.height).toBeGreaterThanOrEqual(under.y + under.height);
      const seen = await chat.evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>("*")]
          .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()) && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
          .map((el) => el.textContent!.trim().slice(0, 40)),
      );
      expect(seen).toEqual([]);
      const strays = await page.evaluate(
        ({ box, step }) => {
          const list = document.querySelector("[data-list-overlay]")!;
          const out: string[] = [];
          for (let y = box.y + 1; y < box.y + box.height - 1; y += step)
            for (let x = box.x + 1; x < box.x + box.width - 1; x += step) {
              const hit = document.elementFromPoint(x, y);
              if (!hit || hit.closest('[data-toasts], [role="tooltip"]')) continue;
              if (!list.contains(hit)) out.push(`${Math.round(x)},${Math.round(y)} ${hit?.tagName ?? "none"} ${(hit?.textContent ?? "").trim().slice(0, 24)}`);
            }
          return out;
        },
        { box: under, step: STEP_PX },
      );
      expect(strays).toEqual([]);
      await overlay.getByRole("button", { name: t(lang, "backToChat") }).click();
      await expect(page.locator("[data-list-overlay][data-open]")).toHaveCount(0);
      await expect(page.locator("[data-composer] textarea")).toBeVisible();
      await context.close();
    });
  }
}
