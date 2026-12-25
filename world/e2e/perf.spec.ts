import { expect, test } from "@playwright/test";

import { ROOM_DRAWS } from "../vite.config";
import { NOTIFY_SHIM, info, type Info } from "./world";

let world: Info;

const WATCH = { frames: 4, seconds: 1, timeout: 180_000 };

test.beforeAll(() => {
  world = info();
});

test("every room draws within its draw-call budget", async ({ page }) => {
  const over: string[] = [];
  const seen: Record<string, number> = {};
  for (const [room, budget] of Object.entries(ROOM_DRAWS)) {
    const view = room === "house" ? "house" : `room:${room}`;
    await page.goto(`${world.world}/?view=${view}&t=0&panel=0&quality=low&probe=1`);
    await expect.poll(() => page.evaluate(() => window.__world?.frames ?? 0)).toBeGreaterThan(0);
    const draws = await page.evaluate(() => window.__world!.drawCalls);
    seen[room] = draws;
    if (draws > budget) over.push(`${room}: ${draws} draw calls, budget ${budget}`);
  }
  expect(over, JSON.stringify(seen)).toEqual([]);
});

test("the television screen costs nothing while it is off and holds still when the camera is far", async ({ page }) => {
  const probe = () => page.evaluate(() => window.__world?.tv ?? null);
  const draws = () => page.evaluate(() => window.__world?.drawCalls ?? 0);
  const frames = () => page.evaluate(() => window.__world?.frames ?? 0);
  const clock = () => page.evaluate(() => ({ frames: window.__world?.frames ?? 0, time: window.__world?.time ?? 0 }));
  const watch = async () => {
    await expect.poll(async () => (await probe())?.paints ?? 0, { timeout: WATCH.timeout }).toBeGreaterThan(0);
    const from = await clock();
    await expect
      .poll(
        async () => {
          const now = await clock();
          return now.frames - from.frames >= WATCH.frames && now.time - from.time >= WATCH.seconds;
        },
        { timeout: WATCH.timeout },
      )
      .toBe(true);
  };
  await page.goto(`${world.world}/?view=room:salon&t=0&panel=0&quality=low&probe=1`);
  await expect.poll(frames).toBeGreaterThan(0);
  expect(await probe()).toMatchObject({ on: false, shown: false, paints: 0 });
  const off = await draws();
  await page.goto(`${world.world}/?view=room:salon&t=0&panel=0&quality=low&probe=1&tv=test`);
  await expect.poll(async () => (await probe())?.paints ?? 0).toBeGreaterThan(0);
  expect(await draws()).toBeLessThanOrEqual(off + 1);
  expect(await draws()).toBeLessThanOrEqual(ROOM_DRAWS.salon);
  await page.goto(`${world.world}/?view=house&panel=0&quality=low&probe=1&tv=test`);
  await watch();
  expect(await probe()).toMatchObject({ on: true, near: false, paints: 1 });
  await page.goto(`${world.world}/?view=room:salon&panel=0&quality=low&probe=1&tv=test`);
  await watch();
  expect((await probe())?.paints ?? 0).toBeGreaterThan(1);
});

test("the scene draws no frames while the desktop window is minimized", async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(NOTIFY_SHIM);
  const page = await context.newPage();
  await page.goto(`${world.world}/?probe=1&quality=low`);
  await expect(page.locator("form[data-login]")).toBeVisible({ timeout: 180_000 });
  await page.locator("#login-key").fill(world.key);
  await page.locator("form[data-login] button[type=submit]").click();
  await expect(page.locator("[data-composer] textarea")).toBeVisible();
  const frames = () => page.evaluate(() => window.__world?.frames ?? 0);
  await expect.poll(() => page.evaluate(() => window.__world?.gpu?.primed ?? false), { timeout: 180_000 }).toBe(true);
  await expect.poll(frames).toBeGreaterThan(10);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("engram-window", { detail: { visible: false } })));
  const parked = (await frames()) + 1;
  await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
  expect(await frames()).toBeLessThanOrEqual(parked);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("engram-window", { detail: { visible: true } })));
  await expect.poll(frames).toBeGreaterThan(parked + 10);
  await context.close();
});
