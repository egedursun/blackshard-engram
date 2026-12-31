import { expect, test, type Page } from "@playwright/test";

import { ROOM_DRAWS, ROOM_DRAWS_STEADY } from "../vite.config";
import { NOTIFY_SHIM, info, type Info } from "./world";

let world: Info;

const WATCH = { frames: 4, seconds: 1, timeout: 180_000 };
// One room's page load, first frame and late layers on the software renderer, with room to spare on a busy machine.
const ROOM_MS = 60_000;

test.beforeAll(() => {
  world = info();
});

const roomUrl = (room: string, extra = "") => `${world.world}/?view=${room === "house" ? "house" : `room:${room}`}&t=0&panel=0&quality=low&probe=1${extra}`;

// Each phase is read from the probe, never from whatever frame happens to be the latest: the first frame drawn (before
// any layer loaded after the house arrives) and the first frame drawn once every one of those layers is in.
async function measure(page: Page, budgets: Record<string, number>, read: "firstDrawCalls" | "steadyDrawCalls"): Promise<void> {
  const over: string[] = [];
  const seen: Record<string, number> = {};
  for (const [room, budget] of Object.entries(budgets)) {
    await page.goto(roomUrl(room));
    await expect.poll(() => page.evaluate((k) => window.__world?.[k] ?? -1, read), { timeout: WATCH.timeout }).toBeGreaterThan(0);
    const draws = await page.evaluate((k) => window.__world![k]!, read);
    seen[room] = draws;
    if (draws > budget) over.push(`${room}: ${draws} draw calls, budget ${budget}`);
  }
  expect(over, JSON.stringify(seen)).toEqual([]);
}

test("every room draws within its draw-call budget on its first frame", async ({ page }) => {
  test.setTimeout(Object.keys(ROOM_DRAWS).length * ROOM_MS);
  await measure(page, ROOM_DRAWS, "firstDrawCalls");
});

test("every room draws within its steady draw-call budget once every late layer is in", async ({ page }) => {
  test.setTimeout(Object.keys(ROOM_DRAWS_STEADY).length * ROOM_MS);
  expect(Object.keys(ROOM_DRAWS_STEADY).sort()).toEqual(Object.keys(ROOM_DRAWS).sort());
  await measure(page, ROOM_DRAWS_STEADY, "steadyDrawCalls");
});

test("the television screen costs nothing while it is off and holds still when the camera is far", async ({ page }) => {
  const probe = () => page.evaluate(() => window.__world?.tv ?? null);
  const draws = () => page.evaluate(() => window.__world?.drawCalls ?? 0);
  const clock = () => page.evaluate(() => ({ frames: window.__world?.frames ?? 0, time: window.__world?.time ?? 0 }));
  const steady = () => page.evaluate(() => window.__world?.steadyDrawCalls ?? -1);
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
  await page.goto(roomUrl("salon"));
  await expect.poll(steady, { timeout: WATCH.timeout }).toBeGreaterThan(0);
  expect(await probe()).toMatchObject({ on: false, shown: false, paints: 0 });
  const off = await steady();
  await page.goto(roomUrl("salon", "&tv=test"));
  await expect.poll(steady, { timeout: WATCH.timeout }).toBeGreaterThan(0);
  await expect.poll(async () => (await probe())?.paints ?? 0).toBeGreaterThan(0);
  expect(await draws()).toBeLessThanOrEqual(off + 1);
  expect(await draws()).toBeLessThanOrEqual(ROOM_DRAWS_STEADY.salon);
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
  await expect.poll(frames).toBeGreaterThan(10);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("engram-window", { detail: { visible: false } })));
  const parked = (await frames()) + 1;
  await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
  expect(await frames()).toBeLessThanOrEqual(parked);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("engram-window", { detail: { visible: true } })));
  await expect.poll(frames).toBeGreaterThan(parked + 10);
  await context.close();
});

test("the whole-station view keeps drawing while it pans, with no frame gap of a second", async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(NOTIFY_SHIM);
  const page = await context.newPage();
  await page.goto(`${world.world}/?probe=1`);
  await expect(page.locator("form[data-login]")).toBeVisible({ timeout: 180_000 });
  await page.locator("#login-key").fill(world.key);
  await page.locator("form[data-login] button[type=submit]").click();
  await expect(page.locator("[data-composer] textarea")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__world?.memory?.programs ?? 0), { timeout: 180_000 }).toBeGreaterThan(40);
  await page.mouse.move(400, 450);
  for (let k = 0; k < 14; k++) await page.mouse.wheel(0, 400);
  await page.evaluate(() => {
    const w = window as unknown as { __gap: { last: number; seen: number; worst: number } };
    w.__gap = { last: performance.now(), seen: window.__world?.frames ?? 0, worst: 0 };
    const tick = () => {
      const f = window.__world?.frames ?? 0;
      const now = performance.now();
      if (f !== w.__gap.seen) {
        w.__gap.worst = Math.max(w.__gap.worst, now - w.__gap.last);
        w.__gap.last = now;
        w.__gap.seen = f;
      }
      setTimeout(tick, 20);
    };
    tick();
  });
  const from = await page.evaluate(() => window.__world?.frames ?? 0);
  await page.mouse.down();
  for (let i = 0; i < 160; i++) await page.mouse.move(400 + Math.sin(i / 10) * 220, 450 + Math.cos(i / 14) * 120);
  await page.mouse.up();
  const r = await page.evaluate(() => ({ frames: window.__world?.frames ?? 0, worst: (window as unknown as { __gap: { worst: number } }).__gap.worst }));
  expect(r.frames - from).toBeGreaterThan(30);
  expect(r.worst).toBeLessThan(1000);
  await context.close();
});
