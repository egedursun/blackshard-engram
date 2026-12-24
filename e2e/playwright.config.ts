import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.BLACKSHARD_E2E_PORT ?? 14520);
const root = path.resolve(import.meta.dirname, "..");

export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: "**/*.spec.ts",
  outputDir: path.join(import.meta.dirname, ".results", "output"),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 6,
  reporter: [["list"]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure", locale: "en-US" },
  projects: [
    { name: "desktop", testDir: path.join(import.meta.dirname, "desktop"), use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", testDir: path.join(import.meta.dirname, "phone"), use: { ...devices["Pixel 7"] } },
    { name: "iphone", testDir: path.join(import.meta.dirname, "phone"), use: { ...devices["iPhone 13"] } },
  ],
  webServer: {
    command: `node node_modules/vite/bin/vite.js --config e2e/vite.e2e.config.ts --port ${port} --strictPort --host 127.0.0.1`,
    cwd: root,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
