import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  outputDir: process.env.ENGRAM_WORLD_E2E_OUT ?? "../node_modules/.e2e-results",
  use: {
    ...devices["Desktop Chrome"],
    headless: true,
    channel: "chromium",
    viewport: { width: 1600, height: 900 },
    locale: "tr-TR",
    trace: "retain-on-failure",
    launchOptions: { args: process.platform === "darwin" && process.env.ENGRAM_WORLD_GL !== "soft" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
});
