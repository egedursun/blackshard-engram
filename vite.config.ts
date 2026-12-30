import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { transformWithEsbuild, type Plugin } from "vite";

import { highlightProblems } from "./src/lib/highlight/budget";

const version: string = JSON.parse(readFileSync(path.resolve(__dirname, "package.json"), "utf8")).version;
const build: string = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: __dirname, stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "dev";
  } catch {
    return "dev";
  }
})();

export function phoneApp({ emit }: { emit: boolean }): Plugin {
  const worker = path.resolve(__dirname, "src/mobile-sw/sw.ts");
  const compile = async () => (await transformWithEsbuild(readFileSync(worker, "utf8"), worker, { loader: "ts", format: "iife", target: "es2021", define: { __APP_VERSION__: JSON.stringify(version), __BUILD_ID__: JSON.stringify(build) } })).code;
  const manifest = JSON.stringify({
    name: "BlackShard",
    short_name: "BlackShard",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: "#07070b",
    theme_color: "#07070b",
    icons: [
      { src: "./mobile/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "./mobile/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  });
  return {
    name: "blackshard-phone-app",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url === "/mobile-sw.js") {
          res.setHeader("Content-Type", "text/javascript");
          res.setHeader("Service-Worker-Allowed", "/");
          res.end(await compile());
          return;
        }
        if (url === "/mobile.webmanifest") {
          res.setHeader("Content-Type", "application/manifest+json");
          res.end(manifest.replace('"start_url":"./"', '"start_url":"./mobile.html"'));
          return;
        }
        next();
      });
    },
    async generateBundle() {
      if (!emit) return;
      this.emitFile({ type: "asset", fileName: "mobile-sw.js", source: await compile() });
      this.emitFile({ type: "asset", fileName: "mobile.webmanifest", source: manifest });
    },
  };
}

function avatarRendererFetch(): Plugin {
  const target = "yield axios.get(characterPath, {";
  const helper =
    "const __bsGet = (url, client, options) => /^(asset|tauri|https?:\\/\\/asset\\.localhost)/.test(url) ? fetch(url).then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.arrayBuffer(); }).then((data) => ({ data })) : client.get(url, options);\n";
  return {
    name: "avatar-renderer-fetch",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("gaussian-splat-renderer-for-lam")) return null;
      if (!code.includes(target)) {
        throw new Error("gaussian-splat-renderer-for-lam: download call not found; update the fetch patch");
      }
      return { code: helper + code.replace(target, "yield __bsGet(characterPath, axios, {"), map: null };
    },
  };
}

export function highlightBudget(): Plugin {
  return {
    name: "blackshard-highlight-budget",
    apply: "build",
    generateBundle(_, bundle) {
      const found = highlightProblems(bundle as unknown as Record<string, { type: string }>);
      if (found.length) this.error(`highlight budget: ${found.join("; ")}`);
    },
  };
}

const host = process.env.TAURI_DEV_HOST;

export const shared = {
  plugins: [avatarRendererFetch(), react(), tailwindcss()],
  optimizeDeps: { exclude: ["gaussian-splat-renderer-for-lam"] },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_ID__: JSON.stringify(build) },
  worker: { format: "es" as const },
};

export default defineConfig({
  plugins: [avatarRendererFetch(), react(), tailwindcss(), phoneApp({ emit: false }), highlightBudget()],
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_ID__: JSON.stringify(build) },
  // The dev server pre-bundles what the pages and the web workers (the code highlighter's, the brain's) import. Vite's
  // first crawl starts from the HTML files (its default, kept here) and never enters a worker, so shiki was found only
  // when the first code block was highlighted; the dependencies were then bundled again under a new hash while pages
  // were open, and the next page could load React twice ("Invalid hook call").
  optimizeDeps: { entries: ["**/*.html", "src/**/worker.ts"], exclude: ["gaussian-splat-renderer-for-lam"] },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  worker: { format: "es" },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: ["es2021", "chrome105", "safari15"],
    minify: "esbuild",
    sourcemap: false,
  },
});
