import { defineConfig, devices } from "@playwright/test";

// Chromium draws with SwiftShader (a software GL on the CPU) except on a Mac's Metal. There a frame of a room at 1600x900
// takes seconds, and every click or read waits for the main thread between frames (10 to 17 s each in a trace on a
// 4-CPU Linux container), so the heaviest tests (a game HUD at twice the pixel density, the television's three page
// loads) took 3.6 to 3.8 of their 4 minutes and went over on CI's runners. Their work is the same; their time is the
// rasterizer's, so the test timeout doubles there.
const SOFTWARE_GL = process.platform !== "darwin" || process.env.ENGRAM_WORLD_GL === "soft";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: SOFTWARE_GL ? 480_000 : 240_000,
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
    launchOptions: { args: SOFTWARE_GL ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] },
  },
});
