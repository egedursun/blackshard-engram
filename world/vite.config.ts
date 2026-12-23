import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  server: { port: 5390, strictPort: true },
  preview: { port: 5390, strictPort: true },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
