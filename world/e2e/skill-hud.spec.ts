import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

import { info, softwareGl } from "./world";

const LONG = "Venera Hekate Blackwell";
const KINDS = ["pool", "bowling", "darts", "archery", "pong"] as const;
// The picker's kind for a pane's `data-skill` (beer pong's pane is "pong", its game "beer_pong").
const PICK: Record<string, string> = { pong: "beer_pong" };
const WIDTHS = [300, 500];
const STATES = ["owner", "engram"] as const;
const TOUCH = 0.5;

type Kind = (typeof KINDS)[number];
type State = (typeof STATES)[number];
type Game = Record<string, unknown> & { turn?: string; thinking?: boolean; status?: string; darts?: { start: number; left: number[] } | null };

function rename(text: string): string {
  return text.replaceAll("Deniz", LONG);
}

function patchGame(game: Game | null | undefined, state: State): void {
  if (!game) return;
  game.turn = state;
  game.thinking = state === "engram";
  if (game.darts) {
    game.darts.start = 12;
    game.darts.left = [12, 12];
  }
}

function patchText(text: string, state: State): string {
  const renamed = rename(text);
  try {
    const body = JSON.parse(renamed) as { game?: Game; event?: { type?: string; game?: Game } };
    if (body.event?.type === "game") patchGame(body.event.game, state);
    else if (body.game) patchGame(body.game, state);
    return JSON.stringify(body);
  } catch {
    return renamed;
  }
}

async function signIn(page: Page, live: { state: State }, width: number, slow: number): Promise<void> {
  const world = info();
  await page.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => ws.send(typeof m === "string" ? patchText(m, live.state) : m));
    ws.onMessage((m) => server.send(m));
  });
  await page.route(/\/api\/game/, async (route) => {
    const res = await route.fetch();
    const type = res.headers()["content-type"] ?? "";
    if (!type.includes("json")) return route.fulfill({ response: res });
    await route.fulfill({ response: res, body: patchText(await res.text(), live.state) });
  });
  await page.goto(`${world.world}/?quality=low`);
  await page.locator("form[data-login]").waitFor({ timeout: 120_000 * slow });
  await page.locator("#login-key").fill(world.key);
  await page.locator("form[data-login]").evaluate((f: HTMLFormElement) => f.requestSubmit());
  await page.locator("form[data-login]").waitFor({ state: "detached", timeout: 120_000 * slow });
  await page.locator("[data-composer]").waitFor({ timeout: 120_000 * slow });
  await page.addStyleTag({ content: `[data-game-pane]{width:${width}px!important;min-width:${width}px!important;max-width:${width}px!important}` });
}

async function openGame(page: Page, kind: Kind, slow: number): Promise<void> {
  const picker = page.locator("[data-game-picker]");
  for (const back of ['[data-action="back-to-games"]', '[data-action="back"]', '[data-action="close-game"]']) {
    if ((await picker.count()) || !(await page.locator(back).count())) continue;
    await page.locator(back).first().click();
    await picker.waitFor({ timeout: 10_000 * slow }).catch(() => {});
  }
  if (!(await picker.count())) {
    if (await page.locator('header [data-action="games"]').count()) await page.locator('header [data-action="games"]').first().click();
    else {
      await page.locator('[data-action="more"]').first().click();
      await page.locator('[data-header-more] [data-action="games"]').click();
    }
  }
  await page.locator("[data-game-picker]").waitFor({ timeout: 60_000 * slow });
  await page.locator(`[data-kind="${PICK[kind] ?? kind}"]`).click();
  await page.locator('[data-action="start-game"]').click();
  await page.locator(`[data-skill="${kind}"] [data-hud]`).waitFor({ timeout: 60_000 * slow });
  await page.waitForTimeout(1500);
}

type Box = { name: string; x: number; y: number; w: number; h: number };

async function hudBoxes(page: Page, kind: Kind): Promise<{ frame: Box; items: Box[] }> {
  return page.evaluate((k) => {
    const root = document.querySelector(`[data-skill="${k}"] [data-hud]`)!;
    const r = root.getBoundingClientRect();
    const items: Box[] = [];
    for (const slot of root.querySelectorAll<HTMLElement>("[data-hud-slot]")) {
      for (const el of slot.children) {
        const b = (el as HTMLElement).getBoundingClientRect();
        if (b.width < 1 || b.height < 1) continue;
        const tag = (el as HTMLElement).dataset;
        const name = `${slot.dataset.hudSlot}:${Object.keys(tag)[0] ?? el.tagName.toLowerCase()}`;
        items.push({ name, x: b.left, y: b.top, w: b.width, h: b.height });
      }
    }
    return { frame: { name: "hud", x: r.left, y: r.top, w: r.width, h: r.height }, items };
  }, kind);
}

function overlap(a: Box, b: Box): boolean {
  return a.x + a.w - TOUCH > b.x && b.x + b.w - TOUCH > a.x && a.y + a.h - TOUCH > b.y && b.y + b.h - TOUCH > a.y;
}

// One test per game, pane width and language: each signs in once and checks both turns, so it stays well inside the
// test timeout on a software GL (SwiftShader in CI), where one test for every game at once did not.
for (const lang of ["tr", "en"] as const) {
  for (const width of WIDTHS) {
    for (const kind of KINDS) {
      test(`${kind}'s HUD at a ${width} px pane in ${lang}, on both turns, with a long engram name: nothing overlaps and nothing leaves the canvas`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: lang === "tr" ? "tr-TR" : "en-GB" });
        await context.addInitScript((l) => {
          localStorage.setItem("engram-world-lang", l);
          localStorage.setItem("engram-world-coach-seen", "1");
        }, lang);
        const page = await context.newPage();
        // A software GL draws the game's venue at seconds a frame, so every wait for the screen is twice as long there
        // (a HUD took over a minute to show on a 4-CPU Linux container).
        const slow = (await softwareGl(page)) ? 2 : 1;
        const live: { state: State } = { state: "owner" };
        const clashes: string[] = [];
        try {
          await signIn(page, live, width, slow);
          for (const state of STATES) {
            live.state = state;
            await openGame(page, kind, slow);
            const { frame, items } = await hudBoxes(page, kind);
            const at = `${kind} ${state}`;
            expect(items.length, `${at}: the HUD shows its elements`).toBeGreaterThan(1);
            for (const b of items) {
              if (b.x < frame.x - TOUCH || b.x + b.w > frame.x + frame.w + TOUCH || b.y < frame.y - TOUCH || b.y + b.h > frame.y + frame.h + TOUCH) clashes.push(`${at}: ${b.name} leaves the canvas`);
            }
            for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (overlap(items[i], items[j])) clashes.push(`${at}: ${items[i].name} × ${items[j].name}`);
            if (state === "engram") {
              const named = await page.locator(`[data-skill="${kind}"] [data-hud] [title*="${LONG}"]`).count();
              expect(named, `${at}: the full name stays in a tooltip`).toBeGreaterThan(0);
            }
            const dir = process.env.ENGRAM_WORLD_HUD_SHOTS;
            if (dir) {
              mkdirSync(dir, { recursive: true });
              await page.locator(`[data-skill="${kind}"] [data-hud]`).locator("..").screenshot({ path: join(dir, `${kind}-${width}-${lang}-${state}.png`) });
            }
          }
          expect(clashes).toEqual([]);
        } finally {
          await page.unrouteAll({ behavior: "ignoreErrors" });
          await context.close();
        }
      });
    }
  }
}
