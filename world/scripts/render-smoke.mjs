#!/usr/bin/env node
// Engram World render smoke: proves a built screen draws in real WebKit (the engine the desktop app's WKWebView uses).
//
//   node world/scripts/render-smoke.mjs [distDir]        (default: world/dist, from `npm run build`)
//
// Serves the built screen from a tiny static server on a free port (the API answers 404, so the screen runs its
// scripted, server-free mode), opens it in one headless WebKit, and loads the house view and the whole-station view.
// It fails on any page error, console error, WebGL error, or a view that draws fewer than SMOKE.minFrames frames in
// SMOKE.watchMs. It prints one line, `render-smoke: ok fps=<house>/<station>` or `render-smoke: FAIL <reason>`, exits
// non-zero on failure, always closes the browser, and finishes within SMOKE.budgetMs.
// Run it under the capture lock (one browser on the machine at a time): capture-lock.sh node world/scripts/render-smoke.mjs
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const world = resolve(here, "..");
const require = createRequire(join(world, "package.json"));

// Each view is watched for half of the ten seconds; a view drawing fewer than minFrames in its five fails. The page is
// opened at a pixel ratio of 1 so a busy machine still loads both views inside the minute.
export const SMOKE = { watchMs: 5_000, minFrames: 30, settleMs: 500, loadMs: 25_000, budgetMs: 60_000, viewport: { width: 1280, height: 800 }, pixelRatio: 1 };

// Console lines that only say the server-free page could not reach an API or the socket; they are expected here.
const NETWORK = /Failed to load resource|WebSocket connection|WebSocket network error|due to access control checks|Fetch API cannot load/i;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".opus": "audio/ogg", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".ktx2": "image/ktx2" };

// The screen reports a frame that threw to /api/render-error (scene/render-guard.ts); here any such report fails.
const reported = [];

function serve(dist) {
  const root = resolve(dist);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/api/render-error" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        try {
          const r = JSON.parse(body);
          reported.push(`render_error: ${String(r.message).slice(0, 160)}${r.mesh ? ` (${r.mesh})` : ""}`);
        } catch {
          reported.push("render_error");
        }
        res.writeHead(204);
        res.end();
      });
      return;
    }
    if (url.pathname.startsWith("/api/") || url.pathname === "/ws") {
      res.writeHead(404, { "content-type": "application/json" });
      return res.end("{}");
    }
    let path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!path.startsWith(root)) {
      res.writeHead(403);
      return res.end();
    }
    if (!existsSync(path) || statSync(path).isDirectory()) path = join(root, "index.html");
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(path).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

// Frames are paced by a 60 Hz timer grid: Playwright's headless WebKit hands out animation frames at about 5 Hz,
// which would say nothing about whether the scene keeps drawing.
const PACE = () => {
  const P = 1000 / 60;
  let queue = [];
  let armed = false;
  let grid = performance.now();
  window.requestAnimationFrame = (cb) => {
    queue.push(cb);
    if (!armed) {
      armed = true;
      const now = performance.now();
      const at = Math.max(now, grid + P);
      grid = at;
      setTimeout(() => {
        armed = false;
        const q = queue;
        queue = [];
        const t = performance.now();
        for (const f of q) f(t);
      }, at - now);
    }
    return 0;
  };
};

async function main() {
  const started = Date.now();
  const dist = resolve(process.argv[2] ?? join(world, "dist"));
  if (!existsSync(join(dist, "index.html"))) return `no built screen at ${dist} (run npm run build)`;
  const layout = JSON.parse(readFileSync(join(world, "layout", "istasyon.json"), "utf8"));
  const [x0, z0, x1, z1] = layout.hull;
  const server = await serve(dist);
  const base = `http://127.0.0.1:${server.address().port}`;
  const { webkit } = require("playwright");
  let browser = null;
  const fps = [];
  try {
    browser = await webkit.launch({ headless: true });
    const context = await browser.newContext({ viewport: SMOKE.viewport, deviceScaleFactor: SMOKE.pixelRatio });
    await context.addInitScript(PACE);
    const page = await context.newPage();
    const problems = reported;
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    page.on("console", (m) => {
      const text = m.text();
      if (/WebGL/i.test(text)) problems.push(`WebGL: ${text.slice(0, 160)}`);
      else if (m.type() === "error" && !NETWORK.test(text)) problems.push(`console error: ${text.slice(0, 160)}`);
    });
    const views = [
      ["house", "view=house"],
      ["station", `view=area:${x0},${z0},${x1},${z1},7.2`],
    ];
    for (const [name, query] of views) {
      await page.goto(`${base}/?panel=0&${query}`, { timeout: SMOKE.loadMs });
      await page.waitForFunction(() => (window.__world?.frames ?? 0) > 0, null, { timeout: SMOKE.loadMs });
      // Late items and the station load after the first frame; give them a moment before counting.
      await page.waitForTimeout(SMOKE.settleMs);
      if (problems.length) return problems[0];
      const from = await page.evaluate(() => window.__world.frames);
      await page.waitForTimeout(SMOKE.watchMs);
      const drawn = (await page.evaluate(() => window.__world.frames)) - from;
      if (problems.length) return problems[0];
      if (drawn < SMOKE.minFrames) return `${name} view drew ${drawn} frames in ${SMOKE.watchMs / 1000} s (needs ${SMOKE.minFrames})`;
      fps.push((drawn / (SMOKE.watchMs / 1000)).toFixed(1));
      if (Date.now() - started > SMOKE.budgetMs) return `took more than ${SMOKE.budgetMs / 1000} s`;
    }
    return { fps, seconds: Math.round((Date.now() - started) / 1000) };
  } finally {
    await browser?.close().catch(() => {});
    server.close();
  }
}

const watchdog = setTimeout(() => {
  console.log(`render-smoke: FAIL took more than ${SMOKE.budgetMs / 1000} s`);
  process.exit(1);
}, SMOKE.budgetMs + 15_000);
main()
  .then((r) => {
    clearTimeout(watchdog);
    if (typeof r === "string") {
      console.log(`render-smoke: FAIL ${r}`);
      process.exit(1);
    }
    console.log(`render-smoke: ok fps=${r.fps.join("/")} in=${r.seconds}s`);
    process.exit(0);
  })
  .catch((e) => {
    clearTimeout(watchdog);
    console.log(`render-smoke: FAIL ${String(e?.message ?? e).split("\n")[0]}`);
    process.exit(1);
  });
