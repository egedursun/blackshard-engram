import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { t } from "../src/panel/strings";
import { Control, info, softwareGl } from "./world";

const WORDS = {
  tr: { ask: "Kimsin?", remembered: "Kumsal olarak hatırlanacak", byUser: "Kumsal · sen belirledin", byAgent: "Valencio · engramın konuşmadan çıkardı", button: "Yazanın adı" },
  en: { ask: "Who are you?", remembered: "Will be remembered as Kumsal", byUser: "Kumsal · set by you", byAgent: "Valencio · your engram worked it out from the conversation", button: "Name of the person writing" },
} as const;

const shots = process.env.ENGRAM_WORLD_SHOTS;

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await target.screenshot({ path: join(shots, `${name}.png`), animations: "disabled" });
}

(["tr", "en"] as const).forEach((lang, n) => {
  test(`each chat has its own name, set by the person or learned by the engram, in ${lang}`, async ({ browser }) => {
    const world = info();
    const control = new Control(world.control);
    const W = WORDS[lang];
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, locale: lang === "tr" ? "tr-TR" : "en-GB" });
    await context.addInitScript((l) => {
      localStorage.setItem("engram-world-lang", l);
      localStorage.setItem("engram-world-coach-seen", "1");
    }, lang);
    const page = await context.newPage();
    await page.goto(`${world.world}/?quality=low`);
    await page.locator("form[data-login]").waitFor({ timeout: 180_000 });
    await page.locator("#login-key").fill(world.free_keys[n]);
    await page.locator("form[data-login] button[type=submit]").click();
    await expect(page.locator("[data-composer] textarea")).toBeVisible({ timeout: 180_000 });
    const chat = page.locator(`section[aria-label="${t(lang, "conversation")}"]`);
    const header = page.locator("[data-conversation-header]");
    const options = () => header.getByRole("button", { name: t(lang, "options") });
    const fresh = page.locator("[data-fresh]");

    const field = fresh.locator("[data-speaker-field]");
    await expect(field).toContainText(W.ask);
    await expect(field.locator("input")).toHaveValue("");
    await shot(chat, `${lang}-1-new-chat-empty`);

    await field.locator("input").fill("Kumsal");
    await field.locator("input").press("Enter");
    await expect(fresh.locator("[data-speaker-hint]")).toHaveText(W.remembered);
    await expect(header.locator("[data-speaker]")).toHaveAttribute("title", W.byUser);
    await shot(chat, `${lang}-2-typed-kumsal`);
    await options().click();
    await expect(page.getByRole("menuitem", { name: W.byUser })).toBeVisible();
    await shot(page, `${lang}-3-menu-typed-kumsal`);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: t(lang, "newChat") }).first().click();
    await expect(fresh.locator("[data-speaker-field] input")).toHaveValue("");
    await expect(options()).toHaveCount(0);
    await shot(chat, `${lang}-4-next-new-chat-empty`);

    await control.turn({ answer: "Memnun oldum Valencio.", tools: [{ name: "speaker_set", input: { name: "Valencio" }, result: JSON.stringify({ talking_with: "Valencio" }) }] });
    await page.locator("[data-composer] textarea").fill("Merhaba, ben Valencio.");
    await page.locator('[data-action="send"]').click();
    // The answer comes after the engram has used the tool with its body (at the item, or on the tablet outside); on a
    // software GL that took longer than the default 30 s on a 4-CPU Linux container.
    const answer = (await softwareGl(page)) ? 120_000 : 30_000;
    await expect(page.locator('li[data-role="agent"]').filter({ hasText: "Memnun oldum Valencio." }).last()).toHaveAttribute("data-status", "done", { timeout: answer });
    await expect(header.locator("[data-speaker]")).toHaveAttribute("title", W.byAgent);
    await expect(header.locator("[data-speaker]")).toHaveAttribute("data-speaker-source", "agent");
    await shot(chat, `${lang}-5-learned-valencio`);
    await options().click();
    await expect(page.getByRole("menuitem", { name: W.byAgent })).toBeVisible();
    await shot(page, `${lang}-6-menu-learned-valencio`);
    await page.keyboard.press("Escape");

    await header.getByRole("button", { name: t(lang, "showList") }).click();
    const list = page.locator("[data-list]");
    await expect(list.locator("[data-row-speaker]")).toHaveCount(2);
    await expect(list.locator(`[data-row-speaker][title="${W.byUser}"]`)).toHaveCount(1);
    await expect(list.locator(`[data-row-speaker][title="${W.byAgent}"]`)).toHaveCount(1);
    await shot(page, `${lang}-7-list-rows`);
    await context.close();
  });
});
