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

export const CHUNK_MAX = 480 * 1024;

export const STARTUP_JS_MAX = 2.75 * 1024 * 1024;

export const STARTUP_ROOTS = [/[\\/]src[\\/]main\.ts$/, /[\\/]src[\\/]panel[\\/]index\.tsx$/];

export const LAZY = [/[\\/]src[\\/]anim[\\/]kits[\\/](?!kit\.ts$|types\.ts$)/];

export type BuiltChunk = { type: "chunk"; fileName: string; code: string; imports: string[]; isEntry: boolean; moduleIds: string[] };

export function startupFiles(bundle: Record<string, { type: string }>): BuiltChunk[] {
  const chunks = Object.values(bundle).filter((c): c is BuiltChunk => c.type === "chunk");
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const roots = chunks.filter((c) => c.isEntry || c.moduleIds.some((id) => STARTUP_ROOTS.some((r) => r.test(id))));
  const seen = new Map<string, BuiltChunk>();
  const stack = [...roots];
  while (stack.length) {
    const c = stack.pop()!;
    if (seen.has(c.fileName)) continue;
    seen.set(c.fileName, c);
    for (const name of c.imports) {
      const next = byName.get(name);
      if (next) stack.push(next);
    }
  }
  return [...seen.values()];
}

export function startupProblems(bundle: Record<string, { type: string }>, max = STARTUP_JS_MAX, chunkMax = CHUNK_MAX): string[] {
  const files = startupFiles(bundle);
  const size = (c: BuiltChunk) => Buffer.byteLength(c.code);
  const total = files.reduce((a, c) => a + size(c), 0);
  const problems = files.filter((c) => size(c) > chunkMax).map((c) => `${c.fileName} is ${size(c)} bytes, above ${chunkMax}`);
  for (const c of files) for (const id of c.moduleIds) if (LAZY.some((r) => r.test(id))) problems.push(`${c.fileName} loads ${id} at startup, which must load later`);
  if (total > max) problems.push(`the screen loads ${total} bytes of JavaScript at startup, above ${max}`);
  return problems;
}

export function startupBudget(): Plugin {
  return {
    name: "engram-world-startup-budget",
    apply: "build",
    generateBundle(_, bundle) {
      const found = startupProblems(bundle as unknown as Record<string, { type: string }>);
      if (found.length) this.error(`startup budget: ${found.join("; ")}`);
    },
  };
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

export const ROOM_DRAWS: Record<string, number> = {
  house: 403,
  salon: 132,
  yatak: 127,
  banyo: 117,
  spor: 115,
  kutuphane: 111,
  komuta: 203,
  atolye: 310,
  robot: 128,
  inceleme: 223,
  gorusme: 113,
  lab: 112,
  muzik: 112,
  teras: 100,
};

const SERVER = process.env.ENGRAM_WORLD_SERVER;

export default defineConfig({
  base: "./",
  plugins: [tailwindcss(), buildGate(shippedProblems), serverNote(SERVER), startupBudget()],
  server: {
    port: 5390,
    strictPort: true,
    proxy: devProxy(SERVER),
  },
  preview: { port: 5390, strictPort: true },
  worker: { format: "es" },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
      },
      output: {
        strictExecutionOrder: true,
        codeSplitting: {
          groups: [
            { name: "three", test: /node_modules[\\/]three[\\/]/, priority: 30, maxSize: CHUNK_MAX },
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
            { name: "markdown", test: /node_modules[\\/](react-markdown|remark-[\w-]+|micromark[\w-]*|mdast-[\w-]+|hast-[\w-]+|unist-[\w-]+|unified|vfile[\w-]*|bail|trough|devlop|is-plain-obj|property-information|space-separated-tokens|comma-separated-tokens|decode-named-character-reference|character-entities[\w-]*|ccount|escape-string-regexp|markdown-table|longest-streak|zwitch|html-url-attributes|estree-util-is-identifier-name|trim-lines|inline-style-parser|style-to-[\w-]+)[\\/]/, priority: 20 },
            { name: "ui", test: /node_modules[\\/](@radix-ui|@floating-ui|lucide-react|class-variance-authority|clsx|tailwind-merge)[\\/]/, priority: 15, maxSize: CHUNK_MAX },
            { name: "moves", test: LAZY[0], priority: 12, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "scene", test: /[\\/]src[\\/](anim|items|scene|character|fx|live|life|house|layout|nav|names|world|view|probe|boot|hud|presence|settings)[\\/.]/, priority: 10, maxSize: CHUNK_MAX },
            { name: "panel", test: /[\\/]src[\\/](panel|ui|protocol)[\\/]/, priority: 5, maxSize: CHUNK_MAX },
          ],
        },
      },
    },
  },
  test: {
    testTimeout: 180000,
    projects: [
      { extends: true, test: { name: "world", include: ["tests/**/*.test.ts"], environment: "node", setupFiles: ["tests/moves.ts"] } },
      { extends: true, test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "happy-dom", setupFiles: ["tests/ui/react-hook.ts", "tests/ui/setup.ts"], alias: { "@/i18n": fileURLToPath(new URL("./tests/ui/blackshard-i18n.ts", import.meta.url)) } } },
    ],
  },
});
