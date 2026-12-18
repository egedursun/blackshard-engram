import path from "node:path";
import { defineConfig } from "vite";

import { phoneApp, shared } from "./vite.config";

export default defineConfig({
  ...shared,
  plugins: [...shared.plugins, phoneApp({ emit: true })],
  base: "./",
  build: {
    target: ["es2021", "chrome105", "safari15"],
    minify: "esbuild",
    sourcemap: false,
    rollupOptions: { input: { mobile: path.resolve(__dirname, "mobile.html") } },
  },
});
