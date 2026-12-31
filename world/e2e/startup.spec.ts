import { expect, test } from "@playwright/test";

import { STARTUP_BUDGET, startupProblems, type StartupLine } from "../scripts/startup.mjs";
import { Control, NOTIFY_SHIM, info, softwareGl } from "./world";

const PAN_MS = 3_000;
const PAN_FRAMES = 3;

// A fresh launch, signed in from a kept key as the desktop app signs in from the keychain: it draws its first frame,
// signs in and becomes interactive within the startup budget (scripts/startup.mjs, for an idle machine), its
// `startup` line reaches the log, and it goes on drawing frames afterwards. A build whose scene stops drawing after
// load (a page error in the frame) fails here.
test("a fresh launch draws, signs in and is interactive within the startup budget, then keeps drawing", async ({ browser }) => {
  const world = info();
  const control = new Control(world.control);
  const context = await browser.newContext({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 1 });
  await context.addInitScript(NOTIFY_SHIM);
  await context.addInitScript(
    ({ id, key }) => {
      localStorage.setItem("engram-world-connection", String(id));
      sessionStorage.setItem(`engram-world-key:${id}`, key);
    },
    { id: world.connection_id, key: world.key },
  );
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${world.world}/?probe=1`);
  await expect.poll(() => page.evaluate(() => window.__engram?.startup.marks.interactive ?? null), { timeout: 120_000 }).not.toBeNull();
  await expect(page.locator("[data-composer] textarea")).toBeVisible();

  // Frames keep coming once the station is in: pan the camera and count what is drawn. A software rasterizer (SwiftShader,
  // World CI's GL) draws the whole station at well under a frame a second, so there the pan lasts until it has drawn the
  // same number of frames, within a minute.
  const software = await softwareGl(page);
  const panMs = software ? 60_000 : PAN_MS;
  const frames = () => page.evaluate(() => window.__world?.frames ?? 0);
  const from = await frames();
  const began = Date.now();
  await page.mouse.move(400, 450);
  await page.mouse.down();
  for (let i = 0; Date.now() - began < panMs && !(software && (await frames()) - from >= PAN_FRAMES); i++) {
    await page.mouse.move(400 + Math.sin(i / 8) * 200, 450 + Math.cos(i / 11) * 100);
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  const drawn = (await frames()) - from;
  const fps = (drawn * 1000) / Math.max(1, Date.now() - began);
  // Headless WebKit under the capture lock runs at background priority and draws the whole station at a few frames a
  // second; a scene that stopped drawing draws none.
  expect(drawn, "frames drawn while panning after load").toBeGreaterThanOrEqual(PAN_FRAMES);
  expect(fps).toBeGreaterThan(0);
  expect(errors, "page errors").toEqual([]);

  // The line the owner's log gets (sent now instead of after the shader warm-up).
  await page.evaluate(() => window.__engram!.startup.finish?.());
  let line: StartupLine | undefined;
  await expect
    .poll(
      async () => {
        const logs = (await control.logs()) as unknown as StartupLine[];
        line = logs.filter((l) => (l as { event?: string }).event === "startup").pop();
        return line ? 1 : 0;
      },
      { timeout: 10_000 },
    )
    .toBe(1);
  // The startup times measure the GL on a software rasterizer (SwiftShader, World CI's GL), not World: there the launch
  // must still draw and become interactive, and only hardware GL is held to the budget's times.
  if (software) test.info().annotations.push({ type: "startup budget", description: "times not held to the budget on a software rasterizer" });
  const budget = software ? { ...STARTUP_BUDGET, firstFrameMs: Infinity, interactiveMs: Infinity, signedInMs: Infinity, longestMs: Infinity } : STARTUP_BUDGET;
  expect(startupProblems(line!, budget), JSON.stringify(line)).toEqual([]);
  const thrown = ((await control.logs()) as unknown as { event?: string }[]).filter((l) => l.event === "render_error");
  expect(thrown, "frames that threw (scene/render-guard.ts)").toEqual([]);
  expect(STARTUP_BUDGET.interactiveMs).toBeGreaterThan(STARTUP_BUDGET.firstFrameMs);
  await context.close();
});
