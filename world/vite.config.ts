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

export const NO_SERVER_NOTE = "Engram World: ENGRAM_WORLD_SERVER is not set, so /api and /ws are not proxied and the screen starts offline. Point it at a world server you started for development, e.g. ENGRAM_WORLD_SERVER=http://127.0.0.1:7741 npm run dev";

export function devProxy(server: string | undefined) {
  const target = server?.trim();
  if (!target) return undefined;
  return { "/api": { target }, "/ws": { target, ws: true } };
}

export function serverNote(server: string | undefined): Plugin {
  return {
    name: "engram-world-server-note",
    apply: "serve",
    configureServer() {
      if (!devProxy(server)) console.warn(NO_SERVER_NOTE);
    },
  };
}

const SERVER = process.env.ENGRAM_WORLD_SERVER;

export default defineConfig({
  base: "./",
  plugins: [tailwindcss(), buildGate(shippedProblems), serverNote(SERVER)],
  server: {
    port: 5390,
    strictPort: true,
    proxy: devProxy(SERVER),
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
