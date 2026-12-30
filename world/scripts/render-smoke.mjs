#!/usr/bin/env node
// Engram World render smoke: proves a built screen draws in real WebKit (the engine the desktop app's WKWebView uses).
//
//   node world/scripts/render-smoke.mjs [distDir]        (default: world/dist, from `npm run build`)
//
// Serves the built screen from a tiny static server on a free port (the API answers 404, so the screen runs its
// scripted, server-free mode), opens it in one headless WebKit, and loads the house view and the whole-station view.
// It fails on any page error, console error, WebGL error, or a view that draws fewer than SMOKE.minFrames frames in
// SMOKE.watchMs. It prints one line, `render-smoke: ok fps=<house>/<station>` or `render-smoke: FAIL <reason>`, exits
// non-zero on failure, always closes the browser, and finishes within SMOKE.budgetMs (90 s by default, SMOKE_BUDGET_MS to change it).
// Run it under the capture lock (one browser on the machine at a time): capture-lock.sh node world/scripts/render-smoke.mjs
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const world = resolve(here, "..");
const require = createRequire(join(world, "package.json"));

// Each view is watched for half of the ten seconds; a view drawing fewer than minFrames in its five fails. The page is
// opened at a pixel ratio of 1 so a busy machine still loads both views inside the minute.
// budgetMs: under the capture lock the browser runs at nice 20, and the scripted screen compiles every shader on its
// first full frame, which on a Mac at a load of about 20 takes 30 to 45 s before the views can be watched (an idle Mac
// needs a few). A healthy build then finishes in 45 to 61 s, so the default allows 90 s; SMOKE_BUDGET_MS overrides it.
export const SMOKE = { watchMs: 5_000, minFrames: 30, settleMs: 500, loadMs: 25_000, budgetMs: Number(process.env.SMOKE_BUDGET_MS) || 90_000, viewport: { width: 1280, height: 800 }, pixelRatio: 1 };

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

const started = Date.now();

// The capture lock starts its command at background priority, where WebKit's first frames take most of a minute on a
// busy Mac. The lock already makes this the only browser running, so the smoke puts itself and its own WebKit back at
// normal priority (macOS only; elsewhere this does nothing).
function foreground() {
  if (process.platform !== "darwin") return;
  const pids = [process.pid];
  try {
    for (const line of execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" }).split("\n")) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
      if (m && /ms-playwright\/webkit/.test(m[3])) pids.push(Number(m[1]));
    }
  } catch {
    return;
  }
  for (const pid of pids) {
    try {
      execFileSync("taskpolicy", ["-B", "-p", String(pid)], { stdio: "ignore" });
    } catch {
      void 0;
    }
  }
}
const phase = (what) => process.env.SMOKE_DEBUG && process.stderr.write(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${what}\n`);

async function main() {
  const dist = resolve(process.argv[2] ?? join(world, "dist"));
  if (!existsSync(join(dist, "index.html"))) return `no built screen at ${dist} (run npm run build)`;
  const server = await serve(dist);
  const base = `http://127.0.0.1:${server.address().port}`;
  const { webkit } = require("playwright");
  let browser = null;
  const fps = [];
  try {
    phase("launch");
    browser = await webkit.launch({ headless: true });
    phase("launched");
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
    phase("goto");
    await page.goto(`${base}/?panel=0`, { timeout: SMOKE.loadMs });
    foreground();
    phase("loaded");
    // The house view first, then the whole station: the same page zoomed all the way out, as the owner does.
    for (const name of ["house", "station"]) {
      if (name === "station") {
        await page.mouse.move(SMOKE.viewport.width / 3, SMOKE.viewport.height / 2);
        for (let k = 0; k < 16; k++) await page.mouse.wheel(0, 400);
      }
      // The late items and the station load after the first frame; the scene must be drawing steadily before counting.
      const base0 = await page.evaluate(() => window.__world?.frames ?? 0);
      phase(`settling ${name} from frame ${base0}`);
      for (let t = 0; ; t++) {
        const f = await page.evaluate(() => window.__world?.frames ?? 0);
        if (f > base0 + 20) break;
        if (problems.length) return problems[0];
        if (Date.now() - started > SMOKE.budgetMs) return `${name} view drew ${f - base0} frames before the time ran out`;
        if (t % 4 === 0) phase(`  ${name} frames ${f}`);
        await page.waitForTimeout(500);
      }
      // Late items and the station load after the first frame; give them a moment before counting.
      await page.waitForTimeout(SMOKE.settleMs);
      if (problems.length) return problems[0];
      phase(`drawing ${name}`);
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
    phase("closing");
    await browser?.close().catch(() => {});
    phase("closed");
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
