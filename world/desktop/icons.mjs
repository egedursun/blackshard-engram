import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "node_modules", "@tauri-apps", "cli", "tauri.js");

const sets = [
  { source: "icons/icon.svg", output: "icons/gen", marker: "icons/gen/icon.icns", sizes: [] },
  { source: "icons/tray.svg", output: "icons/gen/tray", marker: "icons/gen/tray/44x44.png", sizes: ["44"] },
];

const stale = (source, marker) => !existsSync(join(here, marker)) || statSync(join(here, marker)).mtimeMs < statSync(join(here, source)).mtimeMs;

export function icons() {
  for (const set of sets) {
    if (!stale(set.source, set.marker)) continue;
    const args = [cli, "icon", set.source, "--output", set.output, ...set.sizes.flatMap((s) => ["--png", s])];
    const run = spawnSync(process.execPath, args, { cwd: here, stdio: "inherit" });
    if (run.status !== 0) process.exit(run.status ?? 1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) icons();
