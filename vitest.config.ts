import path from "node:path";
import { defineConfig } from "vitest/config";

import { shared } from "./vite.config";

const root = __dirname;
const coverageDir = process.env.BLACKSHARD_COVERAGE_DIR ?? path.join(root, "coverage", "frontend");

const common = {
  environment: "jsdom",
  setupFiles: [path.join(root, "src/test/setup.ts")],
  restoreMocks: true,
  unstubGlobals: true,
  unstubEnvs: true,
  testTimeout: 30_000,
};

export default defineConfig({
  plugins: shared.plugins,
  optimizeDeps: shared.optimizeDeps,
  resolve: {
    alias: [
      { find: "@", replacement: path.join(root, "src") },
      { find: /^gaussian-splat-renderer-for-lam$/, replacement: path.join(root, "node_modules/gaussian-splat-renderer-for-lam/build/gaussian-splat-renderer-for-lam.module.js") },
    ],
  },
  define: { __APP_VERSION__: JSON.stringify("0.0.0-test"), __BUILD_ID__: JSON.stringify("test") },
  test: {
    pool: "threads",
    css: false,
    reporters: process.env.CI ? ["default"] : ["dot"],
    projects: [
      {
        extends: true,
        test: { ...common, name: "unit", include: ["src/**/*.test.{ts,tsx}"], exclude: ["src/**/*.integration.test.{ts,tsx}", "src/**/*.layout.test.ts"] },
      },
      {
        extends: true,
        test: { ...common, name: "integration", include: ["src/**/*.integration.test.{ts,tsx}"] },
      },
      {
        extends: true,
        test: { name: "layout", environment: "node", include: ["src/**/*.layout.test.ts"], testTimeout: 180_000, hookTimeout: 180_000, fileParallelism: false },
      },
    ],
    coverage: {
      provider: "v8",
      reportsDirectory: coverageDir,
      reporter: [["text-summary"], ["json-summary"], ["json"], ["lcovonly", { file: "lcov.info" }]],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/**/*.d.ts",
        "src/lib/preview.ts",
        "src/lib/preview-{archive,collective,dna,media,mobile,people,style,updates}.ts",
        "src/lib/preview-assets/**",
        "src/lib/rules.generated.ts",
        "src/i18n/locales/**",
      ],
    },
  },
});
