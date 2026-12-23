import { defineConfig } from "vitest/config";

const SERVER = process.env.ENGRAM_WORLD_SERVER ?? "http://127.0.0.1:7740";

export default defineConfig({
  base: "./",
  server: {
    port: 5390,
    strictPort: true,
    proxy: {
      "/api": { target: SERVER },
      "/ws": { target: SERVER, ws: true },
    },
  },
  preview: { port: 5390, strictPort: true },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 180000,
  },
});
