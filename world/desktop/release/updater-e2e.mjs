import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PLATFORMS, manifest } from "./manifest.mjs";

export const OFFICIAL = new Set(["com.blackshard.world", "com.blackshard.world.dev"]);
export const PACKAGE = /\.app\.tar\.gz$|-setup\.exe$|\.AppImage$/;
const PLATFORM = process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux";
const READY_WAIT = 8 * 60_000;
const STEP = 1000;

export function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i].replace(/^--/, "");
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

export function feedFor({ version, base, file, signature }) {
  const platform = PLATFORMS.find((p) => p.match(file));
  if (!platform) throw new Error(`not an update package: ${file}`);
  const found = {};
  for (const key of platform.keys) found[key] = { signature: signature.trim(), url: `${base}/${encodeURIComponent(file)}` };
  return manifest({ version, notes: "Engram World end-to-end update check", date: new Date(), found });
}

export function tamper(bytes) {
  const copy = Buffer.from(bytes);
  copy[Math.floor(copy.length / 2)] ^= 0xff;
  return copy;
}

export function logged(file, event) {
  try {
    return fs
      .readFileSync(file, "utf8")
      .split("\n")
      .some((line) => {
        try {
          return JSON.parse(line).event === event;
        } catch {
          return false;
        }
      });
  } catch {
    return false;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, test, limit) {
  const start = Date.now();
  while (Date.now() - start < limit) {
    const value = test();
    if (value) return value;
    await sleep(STEP);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function run(a) {
  for (const need of ["old", "new", "from", "to", "identifier", "work"]) {
    if (!a[need]) throw new Error("usage: updater-e2e.mjs --old <N app|AppImage|setup.exe> --new <folder with the N+1 update package and its .sig> --from <N> --to <N+1> --identifier <test identifier> --work <folder> [--scenarios tamper,launch]");
  }
  if (OFFICIAL.has(a.identifier)) throw new Error(`refusing to run against ${a.identifier}; build the test apps with their own identifier`);
  const work = path.resolve(a.work);
  fs.mkdirSync(work, { recursive: true });
  const log = [];
  const note = (line) => {
    const stamped = `${new Date().toISOString()} ${line}`;
    log.push(stamped);
    console.log(stamped);
  };
  const updateFile = fs.readdirSync(a.new).find((name) => PACKAGE.test(name) && fs.existsSync(path.join(a.new, `${name}.sig`)));
  if (!updateFile) throw new Error(`no signed update package in ${a.new}`);
  const updateBytes = fs.readFileSync(path.join(a.new, updateFile));
  const signature = fs.readFileSync(path.join(a.new, `${updateFile}.sig`), "utf8");
  const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
  let broken = false;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    note(`server: GET ${url.pathname}${broken ? " (tampered package)" : ""}`);
    if (url.pathname === "/latest.json") {
      const base = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(feedFor({ version: a.to, base, file: updateFile, signature })));
      return;
    }
    if (url.pathname === `/${encodeURIComponent(updateFile)}`) {
      const body = broken ? tamper(updateBytes) : updateBytes;
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": body.length });
      res.end(body);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const feed = `http://127.0.0.1:${server.address().port}/latest.json`;
  note(`serving ${updateFile} (${a.to}) at ${feed}`);

  const install = (scenario) => {
    const dir = path.join(work, scenario);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    if (PLATFORM === "mac") {
      const app = path.join(dir, "Engram World.app");
      execFileSync("ditto", [a.old, app]);
      return { dir, target: app, program: path.join(app, "Contents", "MacOS", "engram-world") };
    }
    if (PLATFORM === "linux") {
      const image = path.join(dir, "Engram-World.AppImage");
      fs.copyFileSync(a.old, image);
      fs.chmodSync(image, 0o755);
      return { dir, target: image, program: image };
    }
    execFileSync(a.old, ["/S"], { stdio: "inherit" });
    const exe = path.join(process.env.LOCALAPPDATA, "Engram World", "engram-world.exe");
    return { dir, target: exe, program: exe };
  };
  const installedVersion = (target) => {
    if (PLATFORM === "mac") return execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(target, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
    if (PLATFORM === "linux") {
      const now = sha(fs.readFileSync(target));
      return now === sha(updateBytes) ? a.to : now === sha(fs.readFileSync(a.old)) ? a.from : "unknown";
    }
    return execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item '${target}').VersionInfo.ProductVersion`], { encoding: "utf8" }).trim();
  };
  const children = [];
  const launch = async (installed) => {
    const home = path.join(installed.dir, "home");
    const data = path.join(installed.dir, "data");
    fs.mkdirSync(home, { recursive: true });
    const env = { ...process.env, ENGRAM_WORLD_UPDATE_URL: feed, ENGRAM_WORLD_DATA: data, ENGRAM_WORLD_PORT: String(await freePort()) };
    if (PLATFORM !== "windows") {
      env.HOME = home;
      env.XDG_DATA_HOME = path.join(home, ".local", "share");
      env.XDG_CONFIG_HOME = path.join(home, ".config");
      env.XDG_CACHE_HOME = path.join(home, ".cache");
    }
    const child = spawn(installed.program, [], { env, detached: PLATFORM !== "windows", stdio: ["ignore", "pipe", "pipe"] });
    const out = fs.createWriteStream(path.join(work, `app-${child.pid}.log`));
    child.stdout.pipe(out);
    child.stderr.pipe(out);
    children.push(child);
    note(`launched ${installed.program} as ${child.pid}`);
    return { child, logFile: path.join(data, "logs", "engram-world.log") };
  };
  const stopAll = () => {
    for (const child of children.splice(0)) {
      try {
        if (PLATFORM === "windows") execFileSync("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" });
        else process.kill(-child.pid, "SIGKILL");
      } catch {
        undefined;
      }
    }
    if (PLATFORM === "windows") {
      try {
        execFileSync("taskkill", ["/F", "/IM", "engram-world.exe"], { stdio: "ignore" });
      } catch {
        undefined;
      }
    }
  };

  const results = [];
  const scenarios = String(a.scenarios ?? "tamper,launch").split(",").filter(Boolean);
  try {
    for (const name of scenarios) {
      stopAll();
      note(`--- scenario ${name}`);
      broken = name === "tamper";
      const installed = install(name);
      const before = installedVersion(installed.target);
      if (before !== a.from) throw new Error(`${name}: the installed app reports ${before}, expected ${a.from}`);
      const { logFile } = await launch(installed);
      const result = { scenario: name, from: before };
      if (name === "tamper") {
        await until("the refused package", () => logged(logFile, "update_failed"), READY_WAIT);
        await sleep(3000);
        result.after = installedVersion(installed.target);
        if (result.after !== a.from) throw new Error(`tamper: installed version moved to ${result.after}`);
      } else {
        await until("the installed update", () => installedVersion(installed.target) === a.to || null, READY_WAIT);
        result.after = a.to;
        result.found = logged(logFile, "update_found");
      }
      note(`${name}: ${JSON.stringify(result)}`);
      results.push(result);
    }
  } finally {
    stopAll();
    server.close();
    fs.writeFileSync(path.join(work, "result.json"), JSON.stringify({ platform: PLATFORM, from: a.from, to: a.to, package: updateFile, results, log }, null, 2));
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(args(process.argv.slice(2))).then(
    () => process.exit(0),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
