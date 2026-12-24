import net from "node:net";
import os from "node:os";
import path from "node:path";

import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const harness = "src/test/layout/menus.html";

const VIEWPORTS: Record<string, BrowserContextOptions> = {
  laptop: { viewport: { width: 1040, height: 700 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

let server: ViteDevServer;
let browser: Browser;
let base: string;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

beforeAll(async () => {
  const port = await freePort();
  server = await createServer({
    configFile: path.join(root, "vite.config.ts"),
    root,
    cacheDir: path.join(os.tmpdir(), "blackshard-layout-vite"),
    logLevel: "error",
    clearScreen: false,
    optimizeDeps: { entries: [harness] },
    server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null },
  });
  await server.listen();
  base = `http://127.0.0.1:${port}/${harness}`;
  browser = await chromium.launch();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

interface Measure {
  maxHeight: number;
  available: number;
  top: number;
  bottom: number;
  scrollHeight: number;
  clientHeight: number;
  innerHeight: number;
}

async function open(viewport: string, search: string): Promise<Page> {
  const context = await browser.newContext(VIEWPORTS[viewport]);
  const page = await context.newPage();
  await page.goto(`${base}?${search}`);
  return page;
}

async function measure(page: Page, selector: string): Promise<Measure> {
  const menu = page.locator(selector);
  await menu.waitFor();
  await page.waitForFunction((s) => {
    const el = document.querySelector<HTMLElement>(s);
    return !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== "hidden" && (el.style.maxHeight !== "" || getComputedStyle(el).maxHeight !== "none");
  }, selector);
  await page.waitForTimeout(250);
  return menu.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const available = parseFloat(style.getPropertyValue("--radix-dropdown-menu-content-available-height"));
    return { maxHeight: parseFloat(style.maxHeight), available: Number.isFinite(available) ? available : NaN, top: rect.top, bottom: rect.bottom, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, innerHeight: window.innerHeight };
  });
}

function expectBounded(m: Measure) {
  expect(m.top).toBeGreaterThanOrEqual(0);
  expect(m.bottom).toBeLessThanOrEqual(m.innerHeight);
  expect(m.maxHeight).toBeLessThanOrEqual(m.innerHeight);
  expect(m.scrollHeight).toBeGreaterThan(m.clientHeight);
}

async function scrollToEnd(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    const box = el.getBoundingClientRect();
    const items = el.querySelectorAll('[role^="menuitem"]');
    const last = items[items.length - 1].getBoundingClientRect();
    const header = el.querySelector("[data-menu-header]")?.getBoundingClientRect() ?? null;
    return { atEnd: Math.abs(el.scrollTop + el.clientHeight - el.scrollHeight) <= 1, lastInside: last.top >= box.top && last.bottom <= box.bottom + 1, headerTop: header ? header.top - box.top : null };
  });
}

describe.each(["laptop", "phone"])("menus scroll inside the %s window", (viewport) => {
  it.each(["en", "tr"])("the Specter picker with 12 Specters stays inside the window and scrolls (%s)", async (lang) => {
    const page = await open(viewport, `case=specters&n=12&lang=${lang}`);
    await page.getByRole("button", { name: lang === "en" ? "Choose Specter (12)" : "Specter seç (12)" }).click();
    const selector = "[data-menu-scroll][data-state=open]";
    const m = await measure(page, selector);
    expect(m.available).toBeGreaterThan(0);
    expect(m.maxHeight).toBeCloseTo(m.available, 0);
    expect(m.maxHeight).toBeLessThanOrEqual(m.innerHeight - m.top);
    expectBounded(m);
    const end = await scrollToEnd(page, selector);
    expect(end.atEnd).toBe(true);
    expect(end.lastInside).toBe(true);
    expect(end.headerTop).not.toBeNull();
    expect(Math.abs(end.headerTop ?? 99)).toBeLessThanOrEqual(1);
    await page.context().close();
  }, 120_000);

  it("every shared menu wrapper caps its height and scrolls", async () => {
    const page = await open(viewport, "case=wrappers&n=40&lang=en");
    for (const name of ["row-menu", "menu-button", "add-menu", "menu-content"]) {
      await page.getByRole("button", { name, exact: true }).click();
      const selector = name === "row-menu" || name === "menu-content" ? "[data-menu-scroll][data-state=open]" : `[role=menu][aria-label="${name}"]`;
      const m = await measure(page, selector);
      expectBounded(m);
      if (name === "row-menu" || name === "menu-content") expect(m.maxHeight).toBeCloseTo(m.available, 0);
      const end = await scrollToEnd(page, selector);
      expect(end.lastInside).toBe(true);
      await page.mouse.click(2, 2);
      await page.locator(selector).waitFor({ state: "detached" });
    }
    await page.context().close();
  }, 180_000);
});
