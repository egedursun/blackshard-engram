import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import type { Plugin } from "vite";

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

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [avatarRendererFetch(), react(), tailwindcss()],
  optimizeDeps: { exclude: ["gaussian-splat-renderer-for-lam"] },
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
