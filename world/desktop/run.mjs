import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { check } from "./release/version.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "node_modules", "@tauri-apps", "cli", "tauri.js");
const DEV_SERVER_PORT = "7741";

const [mode, ...extra] = process.argv.slice(2);
const env = { ...process.env };
let args;
if (mode === "dev") {
  env.ENGRAM_WORLD_PORT ??= DEV_SERVER_PORT;
  env.ENGRAM_WORLD_SERVER ??= `http://127.0.0.1:${env.ENGRAM_WORLD_PORT}`;
  args = ["dev", "--config", "tauri.dev.conf.json", ...extra];
} else if (mode === "build") {
  args = ["build", "--no-sign", ...(process.platform === "darwin" ? ["--bundles", "app"] : []), ...extra];
} else if (mode === "release") {
  args = ["build", "--features", "keychain", ...(env.TAURI_SIGNING_PRIVATE_KEY ? ["--config", "tauri.updater.conf.json"] : []), ...extra];
  const { version, problems } = check();
  if (problems.length) {
    console.error(`Engram World ${version}: the versions are out of step with package.json.`);
    for (const p of problems) console.error(`  ${p}`);
    console.error("Run `node desktop/release/version.mjs sync` in world/.");
    process.exit(1);
  }
} else {
  console.error("usage: node desktop/run.mjs dev|build|release [tauri options]");
  process.exit(2);
}

const child = spawn(process.execPath, [cli, ...args], { cwd: here, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
