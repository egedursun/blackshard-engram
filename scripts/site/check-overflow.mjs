import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

import { SITE_URL } from "./page.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, process.argv.slice(2).find((a) => !a.startsWith("--")) ?? ".build/site");
const VERBOSE = process.argv.includes("--verbose");
const WIDTHS = (process.env.WIDTHS ?? "320,360,375,390,393,414,430,768").split(",").map(Number);
const PAGES = (process.env.PAGES ?? "en/,tr/,nojs:,nojs:tr/").split(",");
const ENGINES = (process.env.ENGINES ?? "chromium,webkit").split(",");
const GUARDS = "html,body,main,.footer{overflow-x:visible!important}";
const LONG = "x".repeat(160) + "@" + "y".repeat(80) + ".example";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };

if (!existsSync(join(OUT, "en", "index.html"))) {
  console.error(`No built site in ${OUT}. Run npm run site:build first.`);
  process.exit(1);
}

function serve(pathname) {
  let file = join(OUT, decodeURIComponent(pathname).replace(/^\/+/, ""));
  if (!file.startsWith(OUT)) return { status: 403, contentType: "text/plain", body: "" };
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return { status: 404, contentType: "text/plain", body: "" };
  return { status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) };
}

const server = createServer((req, res) => {
  const { status, contentType, body } = serve(new URL(req.url, "http://x").pathname);
  res.writeHead(status, { "content-type": contentType }).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
const SITE_PATH = new URL(SITE_URL).pathname;

function probe(guards) {
  const vw = document.documentElement.clientWidth;
  window.scrollTo({ left: 100000, behavior: "instant" });
  const reach = window.scrollX + (window.visualViewport ? window.visualViewport.width : window.innerWidth);
  window.scrollTo({ left: 0, behavior: "instant" });
  const style = document.createElement("style");
  style.textContent = guards;
  document.head.append(style);
  const sw = document.documentElement.scrollWidth;
  const iw = window.innerWidth;
  const problems = [];
  if (reach > vw + 0.5) problems.push(`panned to ${Math.round(reach)}px of a ${vw}px viewport`);
  if (sw > vw) problems.push(`scrollWidth ${sw} > clientWidth ${vw} without the overflow guards`);
  if (iw > vw) problems.push(`layout viewport widened to ${iw}px`);
  const offenders = [];
  if (problems.length) {
    const clipped = (el) => {
      for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (c.overflowX !== "visible" || c.contain.includes("paint") || c.position === "fixed") return true;
      }
      return false;
    };
    const name = (el) => {
      const parts = [];
      for (let e = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
        parts.unshift(e.tagName.toLowerCase() + (e.id ? `#${e.id}` : "") + (e.classList.length ? "." + [...e.classList].join(".") : ""));
      }
      return parts.join(" > ");
    };
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if ((!r.width && !r.height) || r.right <= vw + 0.5) continue;
      if (getComputedStyle(el).position === "fixed" || clipped(el)) continue;
      offenders.push(`${name(el)}  right=${Math.round(r.right)} width=${Math.round(r.width)}`);
    }
  }
  style.remove();
  return { bad: problems.length > 0, detail: problems.join("; "), offenders };
}

async function journey({ guards, long, probeSource }) {
  const probe = new Function(`return (${probeSource})`)();
  const found = [];
  const check = (state) => {
    const r = probe(guards);
    if (r.bad) found.push({ state, ...r });
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const click = async (el, ms) => {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.click();
    await (ms ? wait(ms) : frame());
  };

  check("load");
  const step = Math.round(window.innerHeight * 0.9);
  for (let y = step; y < document.documentElement.scrollHeight + step; y += step) {
    window.scrollTo({ top: y, behavior: "instant" });
    await frame();
    check(`scrolled to ${y}px, animating`);
  }
  await wait(1100);
  check("scrolled to the end, settled");

  const menu = document.querySelector("[data-menu]");
  if (menu && menu.offsetParent) {
    window.scrollTo({ top: 0, behavior: "instant" });
    menu.click();
    await wait(300);
    check("menu sheet open");
    menu.click();
  }
  for (const btn of document.querySelectorAll(".lang-btn")) {
    await click(btn, 250);
    check("language menu open");
    document.body.click();
  }
  for (const tab of document.querySelectorAll("[data-show] [role=tab]")) {
    await click(tab);
    check(`showcase ${tab.id}`);
  }
  document.querySelectorAll("details").forEach((d) => (d.open = true));
  document.querySelectorAll("[data-order] [data-field]").forEach((el) => (el.value = long));
  const sent = document.querySelector("[data-order-sent]");
  if (sent) sent.hidden = false;
  await wait(300);
  check("faq open, order form filled and sent");
  return found;
}

const started = Date.now();
const failures = new Map();
await Promise.all(
  ENGINES.map(async (engine) => {
    const browser = await { chromium, webkit }[engine].launch();
    const jobs = WIDTHS.flatMap((width) => PAGES.map((spec) => ({ width, js: !spec.startsWith("nojs:"), path: spec.replace(/^nojs:/, "") })));
    const worker = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const label = `${engine} ${job.width}px /${job.path}${job.js ? "" : " (no JavaScript)"}`;
        const ctx = await browser.newContext({ viewport: { width: job.width, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, javaScriptEnabled: job.js });
        await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
          const url = new URL(route.request().url());
          if (url.origin + url.pathname.slice(0, SITE_PATH.length) === SITE_URL) return route.fulfill(serve(url.pathname.slice(SITE_PATH.length)));
          return route.abort();
        });
        const page = await ctx.newPage();
        await page.goto(BASE + job.path, { waitUntil: "load" });
        if (job.js) await page.waitForSelector("[data-topbar]");
        const found = job.js
          ? await page.evaluate(journey, { guards: GUARDS, long: LONG, probeSource: probe.toString() })
          : await page.evaluate(({ guards, probeSource }) => {
              const run = new Function(`return (${probeSource})`)();
              const first = { state: "load", ...run(guards) };
              document.querySelectorAll("details").forEach((d) => (d.open = true));
              return [first, { state: "faq open", ...run(guards) }];
            }, { guards: GUARDS, probeSource: probe.toString() });
        const bad = found.filter((f) => f.bad);
        if (bad.length) failures.set(label, bad);
        await ctx.close();
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    await browser.close();
  }),
);
server.close();

const seconds = ((Date.now() - started) / 1000).toFixed(1);
const runs = ENGINES.length * WIDTHS.length * PAGES.length;
if (!failures.size) {
  console.log(`No horizontal overflow in ${runs} page runs (${ENGINES.join(" + ")}, ${WIDTHS.join("/")} px, ${PAGES.length} pages) in ${seconds}s`);
  process.exit(0);
}
for (const [label, list] of failures) {
  for (const f of VERBOSE ? list : list.slice(0, 1)) {
    console.error(`✗ ${label} [${f.state}] ${f.detail}`);
    for (const o of VERBOSE ? f.offenders : f.offenders.slice(0, 6)) console.error(`    ${o}`);
  }
}
console.error(`\nHorizontal overflow in ${failures.size} of ${runs} page runs (${seconds}s)`);
process.exit(1);
