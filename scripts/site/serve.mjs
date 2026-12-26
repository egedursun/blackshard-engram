import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";

import { SITE_URL } from "./page.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
const SITE_PATH = new URL(SITE_URL).pathname;

export async function serveSite(out) {
  if (!existsSync(join(out, "en", "index.html"))) {
    console.error(`No built site in ${out}. Run npm run site:build first.`);
    process.exit(1);
  }
  const serve = (pathname) => {
    let file = join(out, decodeURIComponent(pathname).replace(/^\/+/, ""));
    if (!file.startsWith(out)) return { status: 403, contentType: "text/plain", body: "" };
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) return { status: 404, contentType: "text/plain", body: "" };
    return { status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) };
  };
  const server = createServer((req, res) => {
    const { status, contentType, body } = serve(new URL(req.url, "http://x").pathname);
    res.writeHead(status, { "content-type": contentType }).end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    base: `http://127.0.0.1:${server.address().port}/`,
    route: (ctx) =>
      ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
        const url = new URL(route.request().url());
        if (url.origin + url.pathname.slice(0, SITE_PATH.length) === SITE_URL) return route.fulfill(serve(url.pathname.slice(SITE_PATH.length)));
        return route.abort();
      }),
    close: () => server.close(),
  };
}
