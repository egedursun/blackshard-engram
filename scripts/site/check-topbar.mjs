import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

import { serveSite } from "./serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, process.argv.slice(2).find((a) => !a.startsWith("--")) ?? ".build/site");
const LOCALES = (process.env.LOCALES ?? readdirSync(join(ROOT, "site/locales")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).join(",")).split(",");
const FINE = Array.from({ length: 41 }, (_, i) => 900 + i * 10);
const WIDTHS = (process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : [...new Set([360, 375, 414, 600, 601, 768, 820, ...FINE, 1366, 1368, 1440, 1536, 1600, 1920, 2560])]).sort((a, b) => a - b);
const NOJS_WIDTHS = WIDTHS.filter((w) => w > 1200);
const ENGINES = (process.env.ENGINES ?? "chromium,webkit").split(",");

const site = await serveSite(OUT);

function watchMode() {
  window.__modes = [];
  const sample = () => {
    const bar = document.querySelector("[data-topbar]");
    if (bar) window.__modes.push(["compact", "tight"].filter((c) => bar.classList.contains(c)).join(" ") || "full");
    if (document.readyState !== "complete") requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

function probe(js) {
  const bar = document.querySelector("[data-topbar]");
  const row = bar.querySelector(".topbar-in");
  const brand = row.querySelector(".brand");
  const nav = row.querySelector(".nav");
  const end = row.querySelector(".topbar-end");
  const menu = row.querySelector("[data-menu]");
  const room = parseFloat(getComputedStyle(row).getPropertyValue("--nav-room")) || 0;
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const name = (el) => (el.classList.length ? `.${el.classList[0]}` : el.tagName.toLowerCase()) + (el.textContent.trim() ? ` "${el.textContent.trim().slice(0, 24)}"` : "");

  const geometry = () => {
    const problems = [];
    const r = row.getBoundingClientRect();
    const cs = getComputedStyle(row);
    const box = { left: r.left + parseFloat(cs.borderLeftWidth), right: r.right - parseFloat(cs.borderRightWidth), top: r.top + parseFloat(cs.borderTopWidth), bottom: r.bottom - parseFloat(cs.borderBottomWidth) };
    const compact = !shown(nav);
    const items = [...row.children, ...end.children, ...(js && !compact ? nav.children : [])].filter((el) => !el.classList.contains("progress") && shown(el));
    for (const el of items) {
      const b = el.getBoundingClientRect();
      if (b.left < box.left - 0.5 || b.right > box.right + 0.5 || b.top < box.top - 0.5 || b.bottom > box.bottom + 0.5) {
        problems.push(`${name(el)} [${Math.round(b.left)}..${Math.round(b.right)}] leaves .topbar-in [${Math.round(box.left)}..${Math.round(box.right)}]`);
      }
    }
    let spare = Infinity;
    if (js && !compact) {
      const n = nav.getBoundingClientRect();
      for (const a of nav.children) {
        const b = a.getBoundingClientRect();
        if (a.scrollWidth > a.clientWidth + 1) problems.push(`nav link ${name(a)} clips its label`);
        if (b.left < n.left - 0.5 || b.right > n.right + 0.5) problems.push(`nav link ${name(a)} overflows .nav`);
      }
      const left = n.left - brand.getBoundingClientRect().right;
      const right = end.getBoundingClientRect().left - n.right;
      spare = Math.min(left, right) - room;
      if (spare < -0.5) problems.push(`gaps around the nav are ${Math.round(left)}px / ${Math.round(right)}px, below ${room}px`);
      if (Math.abs(left - right) > 1) problems.push(`gaps around the nav are unbalanced: ${Math.round(left)}px / ${Math.round(right)}px`);
    }
    return { compact, problems, spare };
  };

  const now = geometry();
  if (js && now.compact === !shown(menu)) now.problems.push(now.compact ? "compact mode without a menu button" : "full nav and menu button shown together");
  now.mode = ["compact", "tight"].filter((c) => bar.classList.contains(c)).join(" ") || "full";
  if (js && bar.classList.contains("tight")) {
    bar.classList.remove("tight");
    const roomy = geometry();
    bar.classList.add("tight");
    if (!roomy.problems.length) now.problems.push("tight mode although the language label and download button fit");
  } else if (js && now.compact) {
    bar.classList.remove("compact");
    const full = geometry();
    bar.classList.add("compact");
    if (!full.problems.length && full.spare > 2) now.problems.push(`compact mode although the full nav fits with ${Math.round(full.spare)}px to spare`);
  }
  return now;
}

async function checkSheet(page) {
  const problems = [];
  await page.click("[data-menu]");
  await page.waitForTimeout(350);
  const open = await page.evaluate(() => {
    const sheet = document.getElementById("sheet");
    const vw = document.documentElement.clientWidth;
    const out = [];
    if (sheet.hidden || !sheet.getClientRects().length) return ["menu button did not open the sheet"];
    const s = sheet.getBoundingClientRect();
    if (s.left < -0.5 || s.right > vw + 0.5) out.push(`sheet [${Math.round(s.left)}..${Math.round(s.right)}] leaves the ${vw}px viewport`);
    for (const a of sheet.querySelectorAll("a")) {
      const b = a.getBoundingClientRect();
      if (!b.width || b.left < s.left - 0.5 || b.right > s.right + 0.5 || a.scrollWidth > a.clientWidth + 1) out.push(`sheet link "${a.textContent.trim()}" overflows the sheet`);
    }
    return out;
  });
  problems.push(...open);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(50);
  if (await page.evaluate(() => !document.getElementById("sheet").hidden)) problems.push("Escape did not close the sheet");
  return problems;
}

const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function freshLoad(browser, { engine, locale, width, js }) {
  const label = `${engine} ${width}px /${locale}/${js ? "" : " (no JavaScript)"} on load`;
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 1, javaScriptEnabled: js });
  await site.route(ctx);
  if (js) await ctx.addInitScript(watchMode);
  const page = await ctx.newPage();
  await page.goto(`${site.base}${locale}/`, { waitUntil: "load" });
  if (js) {
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
  }
  const result = await page.evaluate(probe, js);
  const problems = [...result.problems];
  if (js) {
    const modes = await page.evaluate(() => window.__modes);
    if (modes.some((m) => m !== result.mode)) problems.push(`topbar switched mode after it was first painted (${[...modes, result.mode].join(" → ")})`);
    if (result.compact) problems.push(...(await checkSheet(page)));
  }
  await ctx.close();
  return { label, problems, compact: result.compact };
}

async function resizeSweep(browser, { engine, locale }) {
  const found = [];
  const ctx = await browser.newContext({ viewport: { width: WIDTHS.at(-1), height: 800 }, deviceScaleFactor: 1 });
  await site.route(ctx);
  const page = await ctx.newPage();
  await page.goto(`${site.base}${locale}/`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  for (const width of [...WIDTHS].reverse().concat(WIDTHS)) {
    await page.setViewportSize({ width, height: 800 });
    await settle(page);
    const r = await page.evaluate(probe, true);
    if (r.problems.length) found.push({ label: `${engine} /${locale}/ resized to ${width}px`, problems: r.problems });
  }
  const isCompact = () => page.evaluate(() => document.querySelector("[data-topbar]").classList.contains("compact"));
  if (!(await isCompact())) {
    await page.setViewportSize({ width: WIDTHS.find((w) => w >= 768) ?? WIDTHS[0], height: 800 });
    await settle(page);
    if (await isCompact()) {
      await page.click("[data-menu]");
      await page.setViewportSize({ width: WIDTHS.at(-1), height: 800 });
      await settle(page);
      const left = await page.evaluate(() => ({ hidden: document.getElementById("sheet").hidden, expanded: document.querySelector("[data-menu]").getAttribute("aria-expanded") }));
      if (!left.hidden || left.expanded !== "false") found.push({ label: `${engine} /${locale}/ widened with the sheet open`, problems: ["sheet stayed open after leaving compact mode"] });
    }
  }
  await ctx.close();
  return found;
}

const started = Date.now();
const failures = [];
const switchAt = new Map();
await Promise.all(
  ENGINES.map(async (engine) => {
    const browser = await { chromium, webkit }[engine].launch();
    const jobs = [
      ...LOCALES.flatMap((locale) => WIDTHS.map((width) => ({ kind: "load", engine, locale, width, js: true }))),
      ...LOCALES.flatMap((locale) => NOJS_WIDTHS.map((width) => ({ kind: "load", engine, locale, width, js: false }))),
      ...LOCALES.map((locale) => ({ kind: "resize", engine, locale })),
    ];
    const worker = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        if (job.kind === "resize") {
          failures.push(...(await resizeSweep(browser, job)));
          continue;
        }
        const r = await freshLoad(browser, job);
        if (r.problems.length) failures.push(r);
        if (job.js && !r.compact) {
          const key = `${engine} /${job.locale}/`;
          switchAt.set(key, Math.min(switchAt.get(key) ?? Infinity, job.width));
        }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    await browser.close();
  }),
);
site.close();

const seconds = ((Date.now() - started) / 1000).toFixed(1);
const loads = ENGINES.length * LOCALES.length * (WIDTHS.length + NOJS_WIDTHS.length);
const summary = [...switchAt].map(([k, w]) => `${k} full nav from ${w}px`).join(", ");
if (!failures.length) {
  console.log(`Top bar fits in ${loads} page loads and ${ENGINES.length * LOCALES.length} resize sweeps (${ENGINES.join(" + ")}, ${LOCALES.join("/")}, ${WIDTHS[0]}-${WIDTHS.at(-1)} px) in ${seconds}s`);
  if (summary) console.log(summary);
  process.exit(0);
}
for (const f of failures) for (const p of f.problems) console.error(`✗ ${f.label}: ${p}`);
console.error(`\nTop bar problems in ${failures.length} runs (${seconds}s)`);
process.exit(1);
