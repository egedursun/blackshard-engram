import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

const SERVER = process.env.ENGRAM_WORLD_SERVER ?? `http://127.0.0.1:${process.env.ENGRAM_WORLD_PORT ?? 7740}`;

export default defineConfig({
  base: "./",
  plugins: [tailwindcss()],
  server: {
    port: 5390,
    strictPort: true,
    proxy: {
      "/api": { target: SERVER },
      "/ws": { target: SERVER, ws: true },
    },
  },
  preview: { port: 5390, strictPort: true },
  worker: { format: "es" },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
      },
    },
  },
  test: {
    testTimeout: 180000,
    projects: [
      { extends: true, test: { name: "world", include: ["tests/**/*.test.ts"], environment: "node" } },
      { extends: true, test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "happy-dom", setupFiles: ["tests/ui/setup.ts"] } },
    ],
  },
});
