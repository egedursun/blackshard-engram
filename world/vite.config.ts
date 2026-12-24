import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { runnerImport, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

export const GATE = "engram-world-build-gate";

export function buildGate(problems: () => Promise<string[]>): Plugin {
  let pending: Promise<string[]> = Promise.resolve([]);
  return {
    name: GATE,
    apply: "build",
    buildStart() {
      pending = problems();
      pending.catch(() => {});
    },
    async buildEnd() {
      const found = await pending;
      if (found.length) this.error(`build gate: ${found.length} problem(s)\n${found.join("\n")}`);
    },
  };
}

export async function shippedProblems(): Promise<string[]> {
  const { module } = await runnerImport<typeof import("./src/build-gate")>("/src/build-gate.ts", { root: ROOT, configFile: false, logLevel: "silent" });
  return module.gateProblems();
}

const SERVER = process.env.ENGRAM_WORLD_SERVER ?? `http://127.0.0.1:${process.env.ENGRAM_WORLD_PORT ?? 7740}`;

export default defineConfig({
  base: "./",
  plugins: [tailwindcss(), buildGate(shippedProblems)],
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
      { extends: true, test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "happy-dom", setupFiles: ["tests/ui/setup.ts"], alias: { "@/i18n": fileURLToPath(new URL("./tests/ui/blackshard-i18n.ts", import.meta.url)) } } },
    ],
  },
});
