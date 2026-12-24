import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

import { Control, info } from "./world";

const here = dirname(fileURLToPath(import.meta.url));
const TEXTS = readFileSync(join(here, "..", "server", "src", "text.rs"), "utf8");
const CODES: [string, string][] = [
  ["invalid_key", "InvalidKey"],
  ["key_invalidated", "KeyInvalidated"],
  ["key_expired", "KeyExpired"],
  ["key_other_profile", "KeyOtherProfile"],
  ["key_rate_limited", "KeyRateLimited"],
  ["unreachable", "Unreachable"],
  ["rate_limited", "RateLimited"],
  ["unknown_connection", "UnknownConnection"],
];
const SIZES: [number, number][] = [
  [1040, 700],
  [1440, 900],
];
const ALERT_MAX_PX = 140;

function textOf(variant: string): { tr: string; en: string } {
  const m = new RegExp(`Code::${variant} => \\(\\s*"((?:[^"\\\\]|\\\\.)*)",\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(TEXTS);
  if (!m) throw new Error(`no text for ${variant}`);
  return { tr: m[1], en: m[2] };
}

for (const [width, height] of SIZES) {
  for (const lang of ["tr", "en"] as const) {
    test(`every sign-in error fits ${width}×${height} in ${lang}: Gir needs no scroll and the alert stays short`, async ({ browser }) => {
      const world = info();
      const context = await browser.newContext({ viewport: { width, height }, locale: lang === "tr" ? "tr-TR" : "en-GB" });
      await context.addInitScript(
        ({ l, id }) => {
          localStorage.setItem("engram-world-lang", l);
          localStorage.setItem("engram-world-coach-seen", "1");
          localStorage.setItem("engram-world-connection", String(id));
          sessionStorage.setItem(`engram-world-key:${id}`, "bsk_saved_for_the_fit_test");
        },
        { l: lang, id: world.connection_id },
      );
      const page = await context.newPage();
      let answer = { code: "invalid_key", tr: "", en: "" };
      await page.route("**/api/login", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: answer }) }));
      await page.goto(`${world.world}/?quality=low`);
      await page.locator("form[data-login]").waitFor({ timeout: 120_000 });
      const submit = page.locator('form[data-login] button[type="submit"]');
      for (const [code, variant] of CODES) {
        answer = { code, ...textOf(variant) };
        await page.locator("#login-key").fill("bsk_wrong");
        await submit.click();
        await expect(page.locator("[data-login-error]")).toBeVisible();
        await page.waitForTimeout(150);
        const scrolled = await page.evaluate(() => {
          const form = document.querySelector("form[data-login]");
          let el = form?.parentElement ?? null;
          while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
          return el ? el.scrollTop : 0;
        });
        expect(scrolled, `${code}: nothing scrolled`).toBe(0);
        const button = await submit.boundingBox();
        expect(button, `${code}: Gir is laid out`).not.toBeNull();
        expect(button!.y + button!.height, `${code}: Gir is above the fold`).toBeLessThanOrEqual(height);
        const alert = await page.locator("#login-error").boundingBox();
        expect(alert!.height, `${code}: the alert is one short sentence and its buttons`).toBeLessThanOrEqual(ALERT_MAX_PX);
      }
      await context.close();
    });
  }
}

for (const lang of ["tr", "en"] as const) {
  test(`the signed-in panel at 1040×700 in ${lang} cuts neither the brand, the connection, the composer status nor its placeholder`, async ({ browser }) => {
    const world = info();
    const control = new Control(world.control);
    const context = await browser.newContext({ viewport: { width: 1040, height: 700 }, locale: lang === "tr" ? "tr-TR" : "en-GB" });
    await context.addInitScript((l) => {
      localStorage.setItem("engram-world-lang", l);
      localStorage.setItem("engram-world-coach-seen", "1");
    }, lang);
    const page = await context.newPage();
    await page.goto(`${world.world}/?quality=low`);
    const form = page.locator("form[data-login]");
    await form.waitFor({ timeout: 120_000 });
    await page.locator("#login-key").fill(world.key);
    await form.locator('button[type="submit"]').click();
    await expect(form).toHaveCount(0, { timeout: 120_000 });
    await expect(page.locator("[data-panel-header] [data-status]")).toBeVisible();
    await page.waitForTimeout(300);
    const cut = await page.evaluate(() => {
      const header = document.querySelector("[data-panel-header]")!;
      const pieces = [header.querySelector<HTMLElement>("[data-world-title]"), ...Array.from(header.querySelectorAll<HTMLElement>("[data-status] > span[aria-hidden]"))];
      return pieces.filter((el): el is HTMLElement => !!el && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent);
    });
    expect(cut, "nothing in the brand line or the connection state is cut short").toEqual([]);
    expect(((await page.locator("[data-world-title]").textContent()) ?? "").startsWith("Engram World")).toBe(true);

    const gate = `fit-${lang}`;
    await control.turn({ answer: "tamam", tools: [{ name: "shell_run", input: { command: "ls" }, result: "{}" }], approvals: [{ tool: 0, state: "allowed", gate }] });
    await page.locator("[data-composer] textarea").fill(lang === "tr" ? "Klasörü listele" : "List the folder");
    await page.locator('[data-action="send"]').click();
    await expect(page.locator("[data-composer-status][data-approval-wait]")).toBeVisible({ timeout: 120_000 });
    await page.locator("[data-composer] textarea").fill("");
    await page.waitForTimeout(300);
    const composer = await page.evaluate(() => {
      const status = document.querySelector<HTMLElement>("[data-composer-status]")!;
      const foot = document.querySelector<HTMLElement>("[data-composer-foot]")!.getBoundingClientRect();
      const box = status.getBoundingClientRect();
      const area = document.querySelector<HTMLTextAreaElement>("[data-composer] textarea")!;
      const style = getComputedStyle(area);
      const probe = document.createElement("span");
      probe.style.font = style.font;
      probe.style.letterSpacing = style.letterSpacing;
      probe.style.whiteSpace = "nowrap";
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      probe.textContent = area.placeholder;
      document.body.appendChild(probe);
      const need = probe.getBoundingClientRect().width;
      probe.remove();
      const room = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return { statusCut: status.scrollWidth > status.clientWidth + 1 || box.right > foot.right + 1 || box.left < foot.left - 1, need, room, placeholder: area.placeholder };
    });
    expect(composer.statusCut, "the composer status reads in full").toBe(false);
    expect(composer.need, `the placeholder "${composer.placeholder}" reads in full`).toBeLessThanOrEqual(composer.room + 1);
    await control.release(gate);
    await context.close();
  });
}
