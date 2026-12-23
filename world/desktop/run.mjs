import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { icons } from "./icons.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "node_modules", "@tauri-apps", "cli", "tauri.js");
const DEV_SERVER_PORT = "7741";

const [mode, ...extra] = process.argv.slice(2);
const env = { ...process.env };
let args;
if (mode === "dev") {
  env.ENGRAM_WORLD_PORT ??= DEV_SERVER_PORT;
  args = ["dev", "--config", "tauri.dev.conf.json", ...extra];
} else if (mode === "build") {
  args = ["build", "--no-sign", ...(process.platform === "darwin" ? ["--bundles", "app"] : []), ...extra];
} else {
  console.error("usage: node desktop/run.mjs dev|build [tauri options]");
  process.exit(2);
}

icons();
const child = spawn(process.execPath, [cli, ...args], { cwd: here, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
