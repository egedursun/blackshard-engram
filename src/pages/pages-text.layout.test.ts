import net from "node:net";
import os from "node:os";
import path from "node:path";

import { chromium, type Browser, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");

const PAGES = ["overview", "automation", "archive", "collective", "questions", "memories", "experiences", "people", "writings", "gallery", "voice", "face", "body", "dna", "account"] as const;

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
    cacheDir: path.join(os.tmpdir(), "blackshard-pages-layout-vite"),
    logLevel: "error",
    clearScreen: false,
    server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null },
  });
  await server.listen();
  base = `http://127.0.0.1:${port}/`;
  browser = await chromium.launch({ args: ["--disable-3d-apis"] });
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

interface Findings {
  pageScroll: string | null;
  rawIds: string[];
  truncatedUiText: string[];
  tightHeadings: string[];
  unevenToolbars: string[];
  tileOverlaps: string[];
  saveBar: string[];
  blankLines: string[];
}

async function open(page: string, lang: string, width: number): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: lang === "tr" ? "tr-TR" : "en-US", reducedMotion: "reduce" });
  const tab = await context.newPage();
  await tab.goto(`${base}?user&page=${page}&lang=${lang}`);
  await tab.waitForSelector("nav");
  await tab.waitForLoadState("networkidle");
  await tab.waitForTimeout(1500);
  return tab;
}

async function inspect(tab: Page, lang: string): Promise<Findings> {
  return tab.evaluate(async (lang) => {
    const load = new Function("path", "return import(path)") as (path: string) => Promise<Record<string, unknown>>;
    const messages = (await load(`/src/i18n/locales/${lang}/index.ts`))[lang] as Record<string, unknown>;
    const { QUESTION_TREE } = (await load("/src/lib/questions.ts")) as { QUESTION_TREE: { title: string }[] };
    const ui = new Set<string>();
    const walk = (value: unknown) => {
      if (typeof value === "string") ui.add(value.trim());
      else if (value && typeof value === "object") Object.values(value).forEach(walk);
    };
    walk(messages);
    for (const part of QUESTION_TREE) ui.add(part.title.trim());

    const shown = (el: Element) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && box.width > 0 && box.height > 0;
    };
    const describe = (el: Element) => (el.textContent ?? "").trim().slice(0, 80);

    const pageScroll = document.documentElement.scrollWidth > window.innerWidth + 1 ? `${document.documentElement.scrollWidth} > ${window.innerWidth}` : null;

    const rawIds: string[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const el = node.parentElement;
      if (!el || !shown(el) || el.closest("code, pre, textarea, .font-mono, details:not([open])")) continue;
      const text = node.textContent ?? "";
      if (/\b[0-9a-f]{32}\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\bC\d{2}-\d{3}\b/i.test(text)) rawIds.push(text.trim().slice(0, 80));
    }

    const truncatedUiText: string[] = [];
    const tightHeadings: string[] = [];
    for (const el of Array.from(document.querySelectorAll("main *"))) {
      if (!shown(el)) continue;
      const style = getComputedStyle(el);
      const clipped = (style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) || (style.webkitLineClamp !== "none" && style.webkitLineClamp !== "" && el.scrollHeight > el.clientHeight + 2);
      if (clipped && ui.has((el.textContent ?? "").trim())) truncatedUiText.push(describe(el));
      if (/^H[1-3]$/.test(el.tagName)) {
        const size = parseFloat(style.fontSize);
        const line = style.lineHeight === "normal" ? size * 1.2 : parseFloat(style.lineHeight);
        if (line < size * 1.1) tightHeadings.push(`${describe(el)} (${line}/${size})`);
      }
    }

    const unevenToolbars: string[] = [];
    for (const select of Array.from(document.querySelectorAll<HTMLElement>("main select[data-slot=select]"))) {
      if (!shown(select)) continue;
      const row = select.parentElement?.parentElement;
      if (!row) continue;
      for (const trigger of Array.from(row.querySelectorAll<HTMLElement>("button[aria-haspopup=listbox]"))) {
        if (!shown(trigger)) continue;
        const a = select.getBoundingClientRect();
        const b = trigger.getBoundingClientRect();
        if (Math.abs(a.top - b.top) < 4 && Math.abs(a.height - b.height) > 1) unevenToolbars.push(`${describe(trigger)} ${b.height} vs ${a.height}`);
      }
    }

    const tileOverlaps: string[] = [];
    for (const frame of Array.from(document.querySelectorAll("main .aspect-\\[16\\/10\\]"))) {
      if (!shown(frame)) continue;
      const leaves = Array.from(frame.querySelectorAll("span")).filter((s) => shown(s) && s.children.length === 0 && (s.textContent ?? "").trim() !== "");
      for (let i = 0; i < leaves.length; i++) {
        for (let j = i + 1; j < leaves.length; j++) {
          const a = leaves[i].getBoundingClientRect();
          const b = leaves[j].getBoundingClientRect();
          const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
          const twice = describe(leaves[i]) === describe(leaves[j]);
          if (overlap || twice) tileOverlaps.push(`${describe(leaves[i])} / ${describe(leaves[j])}`);
        }
      }
      const icon = frame.querySelector("svg");
      const chip = frame.querySelector(".absolute.top-2\\.5");
      if (icon && chip && shown(icon) && shown(chip)) {
        const a = icon.getBoundingClientRect();
        const b = chip.getBoundingClientRect();
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1 && !chip.contains(icon)) tileOverlaps.push(`${describe(chip)} covers the tile icon`);
      }
    }

    const saveBar: string[] = [];
    for (const bar of Array.from(document.querySelectorAll("[data-save-bar] [aria-live]"))) {
      if (!shown(bar)) continue;
      for (const span of Array.from(bar.querySelectorAll("span"))) {
        if (!shown(span)) continue;
        const style = getComputedStyle(span);
        if (style.textOverflow === "ellipsis" && span.scrollWidth > span.clientWidth + 1) saveBar.push(`cut: ${describe(span)}`);
        if (style.whiteSpace === "nowrap" || span.textContent?.startsWith("·")) {
          const line = parseFloat(getComputedStyle(span).lineHeight) || parseFloat(style.fontSize) * 1.5;
          if (span.getBoundingClientRect().height > line * 1.5) saveBar.push(`wraps: ${describe(span)}`);
        }
      }
    }

    const blankLines: string[] = [];
    for (const el of Array.from(document.querySelectorAll("main [aria-live]"))) {
      if (shown(el) && (el.textContent ?? "").trim() === "" && el.children.length === 0 && getComputedStyle(el).position !== "absolute") blankLines.push(`${el.tagName.toLowerCase()}#${el.id || "?"} ${el.getBoundingClientRect().height}px`);
    }

    return { pageScroll, rawIds, truncatedUiText, tightHeadings, unevenToolbars, tileOverlaps, saveBar, blankLines };
  }, lang);
}

describe.each([1040, 1920])("app pages at %ipx", (width) => {
  it.each(PAGES.flatMap((page) => ["tr", "en"].map((lang) => [page, lang] as const)))("%s (%s) keeps text whole, readable and free of raw ids", async (page, lang) => {
    const tab = await open(page, lang, width);
    const found = await inspect(tab, lang);
    await tab.context().close();
    expect(found.pageScroll).toBeNull();
    expect(found.rawIds).toEqual([]);
    expect(found.truncatedUiText).toEqual([]);
    expect(found.tightHeadings).toEqual([]);
    expect(found.unevenToolbars).toEqual([]);
    expect(found.tileOverlaps).toEqual([]);
    expect(found.saveBar).toEqual([]);
    expect(found.blankLines).toEqual([]);
  }, 120_000);
});

async function failing(page: string, lang: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1040, height: 900 }, locale: lang === "tr" ? "tr-TR" : "en-US", reducedMotion: "reduce" });
  await context.addInitScript(() => {
    const controls = window as unknown as { __failAll?: boolean; __previewFail?: { includes: (cmd: string) => boolean } };
    controls.__previewFail = { includes: () => controls.__failAll === true };
  });
  const tab = await context.newPage();
  await tab.goto(`${base}?user&page=${page === "account" ? "overview" : "account"}&lang=${lang}`);
  await tab.waitForSelector("nav");
  await tab.waitForLoadState("networkidle");
  await tab.evaluate((next) => {
    (window as unknown as { __failAll?: boolean }).__failAll = true;
    window.dispatchEvent(new CustomEvent("blackshard:open-page", { detail: next }));
  }, page);
  await tab.waitForTimeout(2500);
  return tab;
}

describe("app pages when every call fails", () => {
  it.each(PAGES.flatMap((page) => ["tr", "en"].map((lang) => [page, lang] as const)))("%s (%s) says what failed instead of showing the bare error", async (page, lang) => {
    const tab = await failing(page, lang);
    const bare = await tab.evaluate(() => {
      const out: string[] = [];
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const el = node.parentElement;
        if (!el || el.closest("details:not([open])")) continue;
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
        const text = (node.textContent ?? "").trim();
        if (/^[a-z]+(?:_[a-z0-9]+)+$/.test(text)) out.push(text);
      }
      return out;
    });
    await tab.context().close();
    expect(bare).toEqual([]);
  }, 120_000);
});

describe("chat settings at 1040px", () => {
  it.each(["tr", "en"])("every tab keeps its labels whole (%s)", async (lang) => {
    const tab = await open("chat", lang, 1040);
    const tabs = await tab.evaluate(async (lang) => {
      const load = new Function("path", "return import(path)") as (path: string) => Promise<Record<string, unknown>>;
      const messages = (await load(`/src/i18n/locales/${lang}/index.ts`))[lang] as { chat: { page: { settings: string }; settings: { tabs: Record<string, string> } } };
      return { open: messages.chat.page.settings, tabs: messages.chat.settings.tabs };
    }, lang);
    await tab.getByRole("button", { name: tabs.open }).first().click();
    const cut: string[] = [];
    for (const [key, label] of Object.entries(tabs.tabs)) {
      await tab.getByRole("tab", { name: label }).first().click();
      await tab.waitForTimeout(600);
      cut.push(
        ...(await tab.evaluate((key) => {
          const found: string[] = [];
          for (const el of Array.from(document.querySelectorAll("[role=dialog] *"))) {
            const style = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            if (box.width === 0 || style.display === "none" || el.closest(".font-mono")) continue;
            const ellipsis = style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1;
            const clamped = key === "connection" && style.webkitLineClamp !== "none" && style.webkitLineClamp !== "" && el.scrollHeight > el.clientHeight + 2;
            const blank = el.hasAttribute("aria-live") && (el.textContent ?? "").trim() === "" && el.children.length === 0 && style.position !== "absolute";
            if (ellipsis || clamped) found.push(`${key}: ${(el.textContent ?? "").trim().slice(0, 60)}`);
            if (blank) found.push(`${key}: empty status line ${box.height}px`);
          }
          return found;
        }, key)),
      );
    }
    await tab.context().close();
    expect(cut).toEqual([]);
  }, 120_000);
});

describe("chat composer at 1040px", () => {
  it.each(["tr", "en"])("shows its whole placeholder, also the long reasons it is disabled (%s)", async (lang) => {
    for (const tab of [await open("chat", lang, 1040), await failing("chat", lang)]) {
      const fit = await tab.evaluate(() => {
        const box = document.querySelector<HTMLTextAreaElement>("main textarea[placeholder]");
        if (!box) return { placeholder: "", nowrap: true, need: 0, have: 0 };
        const style = getComputedStyle(box);
        const probe = document.createElement("div");
        probe.textContent = box.placeholder;
        Object.assign(probe.style, { position: "absolute", visibility: "hidden", boxSizing: "border-box", width: `${box.clientWidth}px`, whiteSpace: "pre-wrap", overflowWrap: "break-word", fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight, padding: style.padding });
        document.body.appendChild(probe);
        const need = probe.offsetHeight;
        probe.remove();
        return { placeholder: box.placeholder, nowrap: getComputedStyle(box, "::placeholder").whiteSpace === "nowrap", need, have: box.clientHeight };
      });
      await tab.context().close();
      expect(fit.placeholder).not.toBe("");
      expect(fit.nowrap).toBe(false);
      expect(fit.have).toBeGreaterThanOrEqual(fit.need - 1);
    }
  }, 120_000);
});
