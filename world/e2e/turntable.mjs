import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const out = resolve(process.argv[2] ?? join(root, "node_modules/.turntable"));
const tag = process.argv[3] ?? "";
const dist = join(out, "dist");
const STYLES = ["short", "bob", "long", "ponytail"];
const BODIES = ["male", "female"];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

mkdirSync(out, { recursive: true });
await build({ root, configFile: false, base: "./", logLevel: "warn", build: { outDir: dist, emptyOutDir: true, chunkSizeWarningLimit: 1e9, rollupOptions: { input: [join(here, "turntable.html"), join(here, "wardrobe.html")] } } });
const gl = process.platform === "darwin" && process.env.ENGRAM_WORLD_GL !== "soft" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ headless: true, args: gl });
const page = await browser.newPage({ viewport: { width: 2400, height: 1500 }, deviceScaleFactor: 1 });
await page.route("http://turntable.local/**", (route) => {
  const u = new URL(route.request().url());
  let p = join(dist, decodeURIComponent(u.pathname));
  if (!existsSync(p) || statSync(p).isDirectory()) p = join(dist, "e2e/turntable.html");
  route.fulfill({ status: 200, contentType: TYPES[extname(p)] ?? "application/octet-stream", body: readFileSync(p) });
});
page.on("pageerror", (e) => console.log("pageerror:", e.message));
const jobs = process.argv[4]
  ? JSON.parse(readFileSync(resolve(process.argv[4]), "utf8"))
  : BODIES.flatMap((body) => STYLES.map((style) => ({ name: `${style}-${body}${tag ? `-${tag}` : ""}`, query: { body, style, tag } })));
for (const job of jobs) {
  const query = new URLSearchParams(Object.entries(job.query).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  await page.goto(`http://turntable.local/e2e/${job.page ?? "turntable"}.html?${query}`);
  await page.waitForFunction(() => document.title === "ready", null, { timeout: 120_000 });
  const file = join(out, `${job.name}.png`);
  mkdirSync(dirname(file), { recursive: true });
  await page.locator("#sheet").screenshot({ path: file });
  console.log(file);
}
await browser.close();
