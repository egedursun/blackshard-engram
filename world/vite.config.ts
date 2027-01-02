import tailwindcss from "@tailwindcss/vite";
import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport, type Connect, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

export const GATE = "engram-world-build-gate";

// Vite names modules with forward slashes on every system; alias targets and paths compared with module ids are kept
// the same way (fileURLToPath gives backslashes on Windows).
const posix = (p: string) => p.replace(/\\/g, "/");

const BLACKSHARD_SRC = posix(fileURLToPath(new URL("../src/", import.meta.url)));

// Whether a module is one of BlackShard's own (../src), whose packages resolve from World's node_modules. Vite names
// modules with forward slashes on every system, and fileURLToPath gives backslashes on Windows, so both are compared
// with forward slashes (on Windows the parity tests could not find react from ../src).
export function onBlackshardSide(importer: string, src = BLACKSHARD_SRC): boolean {
  const slash = (p: string) => p.replace(/\\/g, "/");
  return slash(importer).startsWith(slash(src));
}

export function blackshardSide(): Plugin {
  return {
    name: "engram-world-blackshard-side",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || !onBlackshardSide(importer) || source.startsWith(".") || source.startsWith("/") || source.startsWith("@/") || source.startsWith("\0")) return null;
      return this.resolve(source, join(ROOT, "src", "main.ts"), { ...options, skipSelf: true });
    },
  };
}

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

// The lucide icons that only the About plan's venue and decor lists draw (src/panel/place-icons.tsx imports them and
// no other screen module does). They stay out of the startup "ui" group that holds every other icon and load with the
// plan's own chunk: a long list of venue pieces must not cost the startup bundle.
export const PLACE_ICONS = join(ROOT, "src", "panel", "place-icons.tsx");
function lucideNames(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)) for (const n of m[1].split(",")) if (/^[A-Z]\w*$/.test(n.trim())) out.push(n.trim());
  return out;
}
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
}
export const UI_DEPS = /node_modules[\\/](@radix-ui|@floating-ui|lucide-react|class-variance-authority|clsx|tailwind-merge)[\\/]/;
export function planOnlyIcons(): RegExp | null {
  const elsewhere = new Set(sources(join(ROOT, "src")).filter((f) => f !== PLACE_ICONS).flatMap((f) => lucideNames(readFileSync(f, "utf8"))));
  const mine = lucideNames(readFileSync(PLACE_ICONS, "utf8")).filter((n) => !elsewhere.has(n));
  if (!mine.length) return null;
  const file = (n: string) => n.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([a-zA-Z])(\d)/g, "$1-$2").toLowerCase();
  return new RegExp(`node_modules[\\\\/]lucide-react[\\\\/]dist[\\\\/]esm[\\\\/]icons[\\\\/](${mine.map(file).join("|")})\\.js$`);
}
const PLAN_ICONS = planOnlyIcons();

// 2.767 MiB: the launch marks behind the `startup` log line (src/launch.ts and its calls) must load with the first script.
export const STARTUP_JS_MAX = 2.767 * 1024 * 1024;

export const STARTUP_ROOTS = [/[\\/]src[\\/]main\.ts$/, /[\\/]src[\\/]panel[\\/]index\.tsx$/];

export const LAZY = [/[\\/]src[\\/]anim[\\/]kits[\\/](?!kit\.ts$|types\.ts$)/, /[\\/]src[\\/]music[\\/]/, /[\\/]src[\\/]fx[\\/]props[\\/](meals|beverages|snacks|bar|books|bowling|chores|chores[\\/]\w+|cinema|command|corridor|darts-pool|gamepad|library|meeting|music|private|review|robots|tennis|workshop|hobby|hobby[\\/]\w+|archery|greenhouse|makine|karaoke|cooking|spa|park|park-calm|plaj|plaj-buffet|kamp|kamp-fire|kamp-meals|vessels|tablet)\.ts$/, /[\\/]src[\\/]ui[\\/]picker-list\.tsx$/, /[\\/]src[\\/]ui[\\/]chat[\\/]markdown-blocks\.tsx$/, /[\\/]src[\\/]ui[\\/]chat[\\/]trace[\\/]/, /[\\/]src[\\/]ui[\\/]chat[\\/]viewer\.tsx$/, /[\\/]src[\\/]ui[\\/]chat[\\/]collective[\\/](?!ticks\.ts$)/, /[\\/]src[\\/]ui[\\/]chat[\\/]engram[\\/](?!ids\.ts$|frame-tools\.ts$)/, /[\\/]src[\\/]ui[\\/]chat[\\/](recording-player|peak-wave)\.tsx$/, /[\\/]src[\\/]ui[\\/]chat[\\/]artifacts[\\/](artifact-viewer|artifact-body|office-views|selection-ask|artifact-library|made-view|artifact-panel)\.tsx$/, /[\\/]src[\\/]ui[\\/]chat[\\/]blackshard[\\/](office|archive)\.ts$/, /node_modules[\\/]react-markdown[\\/]/, /[\\/]src[\\/]sfx[\\/]/, /[\\/]src[\\/]scene[\\/]greenhouse\.ts$/, /[\\/]src[\\/]scene[\\/]mirror\.ts$/, /[\\/]src[\\/]scene[\\/]views\.ts$/, /[\\/]src[\\/]scene[\\/]ceilings\.ts$/, /[\\/]src[\\/]scene[\\/]corridor-walls\.ts$/, /[\\/]src[\\/]items[\\/]hallway\.ts$/, /[\\/]src[\\/]scene[\\/]neglect\.ts$/, /[\\/]src[\\/]scene[\\/]primer\.ts$/, /[\\/]src[\\/]items[\\/]cinema[\\/]/, /[\\/]src[\\/]cinema[\\/]/, /[\\/]src[\\/]items[\\/]bowling[\\/]/, /[\\/]src[\\/]items[\\/]music(-room)?\.ts$/, /[\\/]src[\\/]items[\\/]hobby[\\/]/, /[\\/]src[\\/]hobby[\\/]/, /[\\/]src[\\/]scene[\\/]theme-hobby\.ts$/, /[\\/]src[\\/]scene[\\/]theme-venues\.ts$/, /[\\/]src[\\/]items[\\/]archery[\\/]/, /[\\/]src[\\/]items[\\/]pong[\\/]/, /[\\/]src[\\/]items[\\/]go\.ts$/, /[\\/]src[\\/]protocol[\\/]pong\.json$/, /[\\/]src[\\/]items[\\/]greenhouse\.ts$/, /[\\/]src[\\/]items[\\/]makine[\\/]/, /[\\/]src[\\/]items[\\/]dans[\\/]/, /[\\/]src[\\/]items[\\/]karaoke[\\/]/, /[\\/]src[\\/]items[\\/]mutfak[\\/]/, /[\\/]src[\\/]cooking[\\/]/, /[\\/]src[\\/]items[\\/]spa[\\/]/, /[\\/]src[\\/]items[\\/]mops[\\/]/, /[\\/]src[\\/]items[\\/]drones[\\/]/, /[\\/]src[\\/]karaoke[\\/]lyrics\.ts$/, /[\\/]src[\\/]dance[\\/]/, /[\\/]src[\\/]garden[\\/]/, /[\\/]src[\\/]station[\\/](?!registry\.ts$)/, /[\\/]layout[\\/]istasyon\.json$/, /[\\/]src[\\/]live[\\/]hitch\.ts$/, /[\\/]src[\\/]live[\\/]scene\.ts$/, /[\\/]src[\\/]scene[\\/]face\.ts$/, /[\\/]src[\\/]panel[\\/]games[\\/]aim[\\/](routine|rules|sway|props[\\/]sizes)\.ts$/];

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

export const LAYOUT_FILE = /[\\/]layout[\\/]ev-yerlesimi\.json$/;

// The layout as the screen ships it: without the note and the items' Turkish labels, which the screen never reads, and
// without an item's pose or pose look where it is the same point as its stand or look (src/house.ts expandLayout puts
// them back), over a hundred points the startup bundle would otherwise carry twice. The obstacles ship as one row each,
// [name, x0, y0, x1, y1], which expandLayout turns back into { name, box }: five hundred of them would otherwise repeat
// both keys.
export function shippedLayout(text: string): string {
  const d = JSON.parse(text) as { note?: string; items: { name?: string; stand: number[]; look: number[]; pose?: number[]; pose_look?: number[] }[]; obstacles: unknown[] };
  delete d.note;
  const same = (a?: number[], b?: number[]) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
  for (const i of d.items) {
    delete i.name;
    if (same(i.pose, i.stand)) delete i.pose;
    if (same(i.pose_look, i.look)) delete i.pose_look;
  }
  d.obstacles = (d.obstacles as { name: string; box: number[] }[]).map((o) => [o.name, ...o.box]);
  return JSON.stringify(d);
}

export const ANIMATIONS_FILE = /[\\/]assets[\\/]animations\.json$/;

// What the screen reads from the timing table (src/anim/animations.ts `Animation`); the rest (walking legs, paced rows,
// stops, walk-outs, seated offsets, marks) is the server's and the tests' copy of what the moves define in code, which
// the screen reads from the moves themselves. Shipping only these keys keeps the startup bundle to what it uses.
export const ANIMATION_KEYS = ["id", "group", "item", "turn", "enter", "loop", "exit", "held", "beats"] as const;

// The table ships as one row of values per move, in ANIMATION_KEYS order (null where the move has none), which the
// screen expands (src/anim/animations.ts expandAnimations): over a thousand moves would otherwise repeat every key.
export function shippedAnimations(text: string): string {
  const d = JSON.parse(text) as { animations: Record<string, unknown>[] };
  return JSON.stringify({ keys: ANIMATION_KEYS, rows: d.animations.map((a) => ANIMATION_KEYS.map((k) => a[k] ?? null)) });
}

export function layoutTrim(): Plugin {
  return {
    name: "engram-world-layout-trim",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (LAYOUT_FILE.test(id)) return { code: shippedLayout(code), map: null };
      return ANIMATIONS_FILE.test(id) ? { code: shippedAnimations(code), map: null } : null;
    },
  };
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

export const SHIKI_THEME = /[\\/]@shikijs[\\/]themes[\\/]dist[\\/]([\w-]+)\.mjs$/;

export const SHIKI_ONIGURUMA = /[\\/]@shikijs[\\/]engine-oniguruma[\\/]/;

export function shippedThemes(bundle: Record<string, { type: string }>): string[] {
  const chunks = Object.values(bundle).filter((c): c is BuiltChunk => c.type === "chunk");
  return [...new Set(chunks.flatMap((c) => c.moduleIds.map((id) => id.match(SHIKI_THEME)?.[1]).filter((t): t is string => !!t)))].sort();
}

export function highlightProblems(bundle: Record<string, { type: string }>): string[] {
  const problems: string[] = [];
  const themes = shippedThemes(bundle);
  if (themes.length > 1) problems.push(`${themes.length} code colour themes ship (${themes.join(", ")}); the chat highlighter uses one`);
  for (const c of Object.values(bundle).filter((c): c is BuiltChunk => c.type === "chunk")) {
    if (c.moduleIds.some((id) => SHIKI_ONIGURUMA.test(id))) problems.push(`${c.fileName} ships the Oniguruma regex engine; code colouring uses the JavaScript engine`);
  }
  return problems;
}

export function highlightBudget(): Plugin {
  return {
    name: "engram-world-highlight-budget",
    apply: "build",
    generateBundle(_, bundle) {
      const found = highlightProblems(bundle as unknown as Record<string, { type: string }>);
      if (found.length) this.error(`highlight budget: ${found.join("; ")}`);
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
  house: 445,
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
  bar: 165,
  muzik: 112,
  teras: 100,
  oyun: 112,
  sinema: 112,
  hobi: 118,
  bowling: 112,
  okculuk: 112,
};

// The same rooms once every layer loaded after the house is in (main.ts `layers`): the steady scene the screen draws for
// as long as it stays open. Measured on 31 Dec 2026 (SwiftShader, quality low), after the item glow levels were merged
// into one lit class per finish; a late layer that adds draws to a room fails here, as a startup addition fails
// ROOM_DRAWS.
export const ROOM_DRAWS_STEADY: Record<string, number> = {
  house: 958,
  salon: 149, // 148 with the television off; it draws one more while it plays
  yatak: 233,
  banyo: 234,
  spor: 157,
  kutuphane: 133,
  komuta: 189,
  atolye: 363,
  robot: 183,
  inceleme: 299,
  gorusme: 134,
  lab: 158,
  bar: 157,
  muzik: 205,
  teras: 102,
  oyun: 218,
  sinema: 139,
  hobi: 171,
  bowling: 99,
  okculuk: 131,
};

export const MUSIC_ROUTE = "/music/";

export const MUSIC_DIR = fileURLToPath(new URL("./assets/music/", import.meta.url));

export const SFX_ROUTE = "/sfx/";

export const SFX_DIR = fileURLToPath(new URL("./assets/sfx/", import.meta.url));

export function musicPath(url: string | undefined, dir = MUSIC_DIR): string | null {
  return mediaPath(MUSIC_ROUTE, url, dir);
}

export function sfxPath(url: string | undefined, dir = SFX_DIR): string | null {
  return mediaPath(SFX_ROUTE, url, dir);
}

export function mediaPath(route: string, url: string | undefined, dir: string): string | null {
  const path = (url ?? "").split("?")[0];
  if (!path.startsWith(route)) return null;
  const name = path.slice(route.length);
  if (!/^[a-z0-9][a-z0-9-]{0,90}\.opus$/.test(name)) return null;
  const file = join(dir, name);
  try {
    return statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

export function byteRange(header: string | undefined, size: number): [number, number] | null | "bad" {
  const spec = header?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!header) return null;
  if (!spec || size === 0 || (spec[1] === "" && spec[2] === "")) return "bad";
  const [start, end] = spec[1] === "" ? [Math.max(0, size - Number(spec[2])), size - 1] : [Number(spec[1]), spec[2] === "" ? size - 1 : Math.min(Number(spec[2]), size - 1)];
  if (spec[1] === "" && Number(spec[2]) === 0) return "bad";
  return start > end || start >= size ? "bad" : [start, end];
}

export function musicMiddleware(dir = MUSIC_DIR): Connect.NextHandleFunction {
  return mediaMiddleware(MUSIC_ROUTE, dir);
}

export function sfxMiddleware(dir = SFX_DIR): Connect.NextHandleFunction {
  return mediaMiddleware(SFX_ROUTE, dir);
}

export function mediaMiddleware(route: string, dir: string): Connect.NextHandleFunction {
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    if (!(req.url ?? "").startsWith(route)) return next();
    const file = mediaPath(route, req.url, dir);
    if (!file || (req.method !== "GET" && req.method !== "HEAD")) {
      res.statusCode = 404;
      return res.end();
    }
    const size = statSync(file).size;
    const range = byteRange(req.headers.range, size);
    res.setHeader("Content-Type", "audio/ogg");
    res.setHeader("Accept-Ranges", "bytes");
    if (range === "bad") {
      res.statusCode = 416;
      res.setHeader("Content-Range", `bytes */${size}`);
      return res.end();
    }
    const [start, end] = range ?? [0, size - 1];
    res.statusCode = range ? 206 : 200;
    if (range) res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.setHeader("Content-Length", String(end - start + 1));
    if (req.method === "HEAD") return res.end();
    createReadStream(file, { start, end }).pipe(res);
  };
}

export function musicFiles(dir = MUSIC_DIR, sfx = SFX_DIR): Plugin {
  return {
    name: "engram-world-music",
    configureServer(server) {
      server.middlewares.use(musicMiddleware(dir));
      server.middlewares.use(sfxMiddleware(sfx));
    },
    configurePreviewServer(server) {
      server.middlewares.use(musicMiddleware(dir));
      server.middlewares.use(sfxMiddleware(sfx));
    },
  };
}

const SERVER = process.env.ENGRAM_WORLD_SERVER;

export default defineConfig({
  base: "./",
  plugins: [tailwindcss(), buildGate(shippedProblems), serverNote(SERVER), startupBudget(), highlightBudget(), musicFiles(), layoutTrim()],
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
            { name: "ui", test: (id: string) => UI_DEPS.test(id) && !PLAN_ICONS?.test(id), priority: 15, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "late", test: /[\\/]src[\\/](live[\\/]hitch\.ts$|scene[\\/]theme-venues\.ts$|protocol[\\/]pong\.json$|items[\\/](hallway\.ts$|cinema[\\/]|bowling[\\/]|archery[\\/]|pong[\\/]|go\.ts$|makine[\\/]|dans[\\/]|karaoke[\\/]|spa[\\/]|mutfak[\\/]|drones[\\/]|mops[\\/]|music(-room)?\.ts$)|cinema[\\/]|panel[\\/]games[\\/]bowling[\\/]rules\.ts$|tv[\\/]font\.ts$)/, priority: 13, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "dance", test: /[\\/](src[\\/](dance[\\/]|music[\\/]catalogue\.ts$)|assets[\\/]music\.json$)/, priority: 13, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "cooking", test: /[\\/]src[\\/](anim[\\/]kits[\\/]cooking(\.ts$|[\\/])|cooking[\\/]|fx[\\/]props[\\/]cooking\.ts$|sfx[\\/]cooking\.ts$|protocol[\\/]cooking\.json$)/, priority: 13, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "moves", test: LAZY[0], priority: 12, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            // The station's own modules and its layout stay in the station's lazy chunk, also when a lazy move or prop
            // (the park's) reads its sizes or its layout: never pulled into the startup scene group as a dependency.
            { name: "station", test: /[\\/](src[\\/]station[\\/](?!registry\.ts$)|layout[\\/]istasyon\.json$)/, priority: 11, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "aim", test: LAZY[LAZY.length - 1], priority: 14, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "dishes", test: LAZY[2], priority: 12, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "rooms", test: /[\\/]src[\\/](karaoke[\\/]lyrics\.ts$|items[\\/]hobby[\\/]|hobby[\\/]|scene[\\/]theme-hobby\.ts$|items[\\/]greenhouse\.ts$|garden[\\/])/, priority: 12, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
            { name: "scene", test: /[\\/]src[\\/](?!scene[\\/]([\w-]+-canvas|greenhouse|theme-hobby|theme-venues|mirror|views|neglect|primer|face|ceilings|corridor-walls)\.ts$|live[\\/]scene\.ts$|items[\\/](cinema[\\/]|bowling[\\/]|archery[\\/]|pong[\\/]|go\.ts$|makine[\\/]|dans[\\/]|karaoke[\\/]|spa[\\/]|mutfak[\\/]|drones[\\/]|mops[\\/]|music(-room)?\.ts$|hallway\.ts$|hobby[\\/]))(anim|items|scene|character|fx|live|life|house|layout|nav|names|world|view|probe|boot|hud|presence|settings)[\\/.]/, priority: 10, maxSize: CHUNK_MAX },
            { name: "words", test: /[\\/]src[\\/](panel[\\/](strings|field-words)|ui[\\/]chat[\\/]tool-words)\.ts$/, priority: 5, maxSize: CHUNK_MAX, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
  test: {
    // A test's time limit is a hang guard. World CI's 4-core runners are several times slower than a developer's
    // machine: single sweep and clip tests took 190 to 215 s there (film's accessories, the picnic snaps), so CI
    // gives each test ten minutes.
    testTimeout: process.env.CI ? 600_000 : 180_000,
    projects: [
      { extends: true, test: { name: "world", include: ["tests/**/*.test.ts"], exclude: ["tests/parity/**", "**/node_modules/**"], environment: "node", setupFiles: ["tests/moves.ts"], alias: { "@/": posix(fileURLToPath(new URL("../src/", import.meta.url))) } } },
      { extends: true, plugins: [blackshardSide()], test: { name: "parity", include: ["tests/parity/**/*.test.{ts,tsx}"], environment: "happy-dom", setupFiles: ["tests/ui/react-hook.ts", "tests/ui/setup.ts", "tests/parity/setup.ts"], alias: [{ find: /^@\/lib\/api$/, replacement: posix(fileURLToPath(new URL("./tests/parity/blackshard-api.ts", import.meta.url))) }, { find: /^@tauri-apps\/.*$/, replacement: posix(fileURLToPath(new URL("./tests/parity/tauri.ts", import.meta.url))) }, { find: /^@\//, replacement: BLACKSHARD_SRC }] } },
      { extends: true, test: { name: "ui", include: ["tests/ui/**/*.test.tsx"], environment: "happy-dom", setupFiles: ["tests/ui/react-hook.ts", "tests/ui/setup.ts"], alias: { "@/i18n": posix(fileURLToPath(new URL("./tests/ui/blackshard-i18n.ts", import.meta.url))) } } },
    ],
  },
});
