import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createWriteStream, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

import type { Info } from "./world";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const server = join(root, "server");
const windows = process.platform === "win32";

function run(command: string, args: string[], cwd: string): string {
  const done = spawnSync(command, args, { cwd, encoding: "utf8", shell: windows, maxBuffer: 256 * 1024 * 1024, env: process.env });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} failed\n${done.stderr}\n${done.stdout.slice(-4000)}`);
  return done.stdout;
}

function buildServer(): string {
  const out = run("cargo", ["build", "--locked", "--features", "e2e", "--bin", "engram-world-e2e", "--message-format=json"], server);
  for (const line of out.split("\n").reverse()) {
    if (!line.startsWith("{")) continue;
    const msg = JSON.parse(line) as { reason?: string; target?: { name?: string }; executable?: string | null };
    if (msg.reason === "compiler-artifact" && msg.target?.name === "engram-world-e2e" && msg.executable) return msg.executable;
  }
  throw new Error("cargo did not report the engram-world-e2e executable");
}

function start(binary: string, data: string, screen: string): Promise<{ child: ChildProcess; info: Info }> {
  return new Promise((ok, fail) => {
    const child = spawn(binary, ["--data", data, "--screen", screen], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, RUST_BACKTRACE: "1" } });
    child.stderr!.pipe(createWriteStream(join(data, "server.stderr")));
    const lines = createInterface({ input: child.stdout! });
    const timer = setTimeout(() => fail(new Error("the e2e world server did not report its ports")), 60_000);
    lines.once("line", (line) => {
      clearTimeout(timer);
      ok({ child, info: JSON.parse(line) as Info });
    });
    child.once("exit", (code) => fail(new Error(`the e2e world server exited with ${code}`)));
  });
}

export default async function setup(): Promise<() => Promise<void>> {
  const base = mkdtempSync(join(tmpdir(), "engram-world-e2e-"));
  const screen = join(base, "screen");
  const data = join(base, "data");
  run("npx", ["vite", "build", "--outDir", screen, "--emptyOutDir", "--logLevel", "warn"], root);
  const binary = buildServer();
  mkdirSync(data, { recursive: true });
  const { child, info } = await start(binary, data, screen);
  const file = join(base, "info.json");
  writeFileSync(file, JSON.stringify(info));
  process.env.ENGRAM_WORLD_E2E = file;
  return async () => {
    child.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    if (!process.env.ENGRAM_WORLD_E2E_KEEP) rmSync(base, { recursive: true, force: true });
  };
}
