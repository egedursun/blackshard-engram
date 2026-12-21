import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { assemble } from "./updater-manifest.mjs";

const OFFICIAL = new Set(["com.blackshard.desktop", "com.blackshard.desktop.dev"]);
const PLATFORM = process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux";
const READY_WAIT = 8 * 60_000;
const EXIT_WAIT = 90_000;

function args(argv) {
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

const a = args(process.argv.slice(2));
for (const need of ["old", "new", "from", "to", "identifier", "work"]) {
  if (!a[need]) {
    console.error("usage: updater-e2e.mjs --old <N app|AppImage|setup.exe> --new <folder with N+1 update packages and .sig files> --from <N> --to <N+1> --identifier <test identifier> --work <folder> [--scenarios launch,quit,tamper] [--home <folder>]");
    process.exit(2);
  }
}
if (OFFICIAL.has(a.identifier)) {
  console.error(`refusing to run against ${a.identifier}; build the test apps with their own identifier`);
  process.exit(2);
}

const work = path.resolve(a.work);
const home = a.home ? path.resolve(a.home) : PLATFORM === "windows" ? null : path.join(work, "home");
const scenarios = (a.scenarios ?? (PLATFORM === "windows" ? "tamper,launch" : "tamper,quit,launch")).split(",").filter(Boolean);
const log = [];
const note = (line) => {
  const stamped = `${new Date().toISOString()} ${line}`;
  log.push(stamped);
  console.log(stamped);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

const updateFile = fs.readdirSync(a.new).find((name) => /\.app\.tar\.gz$|-setup\.exe$|\.AppImage$/.test(name) && fs.existsSync(path.join(a.new, `${name}.sig`)));
if (!updateFile) {
  console.error(`no signed update package in ${a.new}`);
  process.exit(2);
}
const updateBytes = fs.readFileSync(path.join(a.new, updateFile));
const tampered = Buffer.from(updateBytes);
tampered[Math.floor(tampered.length / 2)] ^= 0xff;

let tamper = false;
const requests = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  requests.push({ at: new Date().toISOString(), path: url.pathname, tamper });
  note(`server: GET ${url.pathname}${tamper ? " (tampered package)" : ""}`);
  if (url.pathname === "/latest.json") {
    const base = `http://127.0.0.1:${server.address().port}`;
    const manifest = assemble({ version: a.to, notes: "BlackShard end-to-end update check", base, files: [{ name: updateFile, signature: fs.readFileSync(path.join(a.new, `${updateFile}.sig`), "utf8") }] });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(manifest));
    return;
  }
  if (url.pathname === `/${encodeURIComponent(updateFile)}`) {
    const body = tamper ? tampered : updateBytes;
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

function dataDir(base) {
  if (PLATFORM === "mac") return path.join(base, "Library", "Application Support", a.identifier);
  if (PLATFORM === "linux") return path.join(base, ".local", "share", a.identifier);
  return path.join(process.env.APPDATA, a.identifier);
}

function prepareData(base) {
  const dir = dataDir(base);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ".autostart-registered"), "");
  return dir;
}

function windowsInstallDir() {
  return path.join(process.env.LOCALAPPDATA, "BlackShard");
}

function windowsExe() {
  const dir = windowsInstallDir();
  const exe = fs.readdirSync(dir).find((name) => name.toLowerCase().endsWith(".exe") && !name.toLowerCase().startsWith("uninstall"));
  return path.join(dir, exe);
}

function install(scenario) {
  const dir = path.join(work, scenario);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  if (PLATFORM === "mac") {
    const app = path.join(dir, "BlackShard.app");
    execFileSync("ditto", [a.old, app]);
    return { target: app, program: path.join(app, "Contents", "MacOS", fs.readdirSync(path.join(app, "Contents", "MacOS"))[0]) };
  }
  if (PLATFORM === "linux") {
    const image = path.join(dir, "BlackShard.AppImage");
    fs.copyFileSync(a.old, image);
    fs.chmodSync(image, 0o755);
    return { target: image, program: image };
  }
  execFileSync(a.old, ["/S"], { stdio: "inherit" });
  const exe = windowsExe();
  return { target: exe, program: exe };
}

function installedVersion(target) {
  if (PLATFORM === "mac") return execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(target, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
  if (PLATFORM === "linux") return sha256(target) === crypto.createHash("sha256").update(updateBytes).digest("hex") ? a.to : sha256(target) === sha256(a.old) ? a.from : "unknown";
  return execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item '${target}').VersionInfo.ProductVersion`], { encoding: "utf8" }).trim();
}

function environment() {
  const env = { ...process.env, BLACKSHARD_UPDATE_URL: feed };
  delete env.BLACKSHARD_UPDATES;
  if (home) {
    env.HOME = home;
    if (PLATFORM === "linux") {
      env.XDG_DATA_HOME = path.join(home, ".local", "share");
      env.XDG_CONFIG_HOME = path.join(home, ".config");
      env.XDG_CACHE_HOME = path.join(home, ".cache");
    }
  }
  return env;
}

const launched = new Set();

function launch(program) {
  const child = spawn(program, ["--autostart"], { env: environment(), detached: PLATFORM !== "windows", stdio: ["ignore", "pipe", "pipe"] });
  const out = fs.createWriteStream(path.join(work, `app-${child.pid}.log`));
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  launched.add(child.pid);
  note(`launched ${program} as ${child.pid}`);
  return child;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function running(match) {
  if (PLATFORM === "windows") {
    const out = execFileSync("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${match}' } | ForEach-Object { $_.ProcessId }`], { encoding: "utf8" });
    return out.split(/\s+/).filter(Boolean).map(Number);
  }
  try {
    return execFileSync("pgrep", ["-f", match], { encoding: "utf8" }).split(/\s+/).filter(Boolean).map(Number).filter((pid) => pid !== process.pid);
  } catch {
    return [];
  }
}

function hardStop(match) {
  for (const pid of running(match)) {
    note(`stopping ${pid} hard`);
    if (PLATFORM === "windows") execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)], { stdio: "ignore" });
    else
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        undefined;
      }
  }
}

async function until(what, test, limit) {
  const start = Date.now();
  while (Date.now() - start < limit) {
    const value = test();
    if (value) return value;
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const results = [];
let current = null;

function powershell(command) {
  try {
    return execFileSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8", timeout: 60_000 });
  } catch (error) {
    return `failed: ${error.message}`;
  }
}

function diagnose() {
  if (PLATFORM !== "windows") return;
  const shot = path.join(work, "screen.png").replaceAll("'", "''");
  const sections = [
    ["windows", "Get-Process | Where-Object { $_.MainWindowTitle } | Format-Table -AutoSize Id,ProcessName,MainWindowTitle | Out-String -Width 300"],
    ["processes", "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'setup|blackshard|updater' } | Format-List ProcessId,ParentProcessId,Name,CommandLine | Out-String -Width 400"],
    ["installer registry", "Get-ChildItem HKCU:\\Software -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.PSPath 'BlackShard' } | Where-Object { Test-Path $_ } | ForEach-Object { $_; Get-ItemProperty $_ | Format-List | Out-String -Width 300 }"],
    ["installer temp", "Get-ChildItem $env:TEMP -Directory -Filter '*updater*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName; Get-ChildItem $_.FullName | Format-Table -AutoSize Name,Length,LastWriteTime | Out-String -Width 300 }"],
    ["screenshot", `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Left,$b.Top,0,0,$i.Size); $i.Save('${shot}'); 'saved'`],
  ];
  const lines = sections.map(([title, command]) => `## ${title}\n${powershell(command)}`);
  if (current) {
    const files = fs.existsSync(current) ? fs.readdirSync(current) : [];
    lines.push(`## updates folder\n${files.join("\n")}\n${fs.existsSync(path.join(current, "state.json")) ? fs.readFileSync(path.join(current, "state.json"), "utf8") : "no state.json"}`);
  }
  fs.writeFileSync(path.join(work, "diagnose.txt"), lines.join("\n\n"));
}

async function scenario(name) {
  stopEverything();
  note(`--- scenario ${name}`);
  tamper = name === "tamper";
  const installed = install(name);
  const data = prepareData(home ?? os.homedir());
  if (PLATFORM === "mac") prepareData(os.homedir());
  const updates = path.join(data, "updates");
  current = updates;
  const keep = crypto.randomUUID();
  fs.writeFileSync(path.join(data, "keep.txt"), keep);
  const before = installedVersion(installed.target);
  if (before !== a.from) throw new Error(`${name}: the installed app reports ${before}, expected ${a.from}`);
  const started = Date.now();
  let app = launch(installed.program);
  const match = PLATFORM === "mac" ? path.join(installed.target, "Contents", "MacOS") : installed.target;
  const result = { scenario: name, from: before, started: new Date(started).toISOString() };

  if (name === "tamper") {
    const saved = await until("the signature failure", () => readJson(path.join(updates, "state.json"))?.lastFailure === "signature", READY_WAIT);
    result.failure = saved && "signature";
    result.pendingKept = fs.existsSync(path.join(updates, "pending.bin")) || fs.existsSync(path.join(updates, "pending.json"));
    hardStop(match);
    await sleep(2000);
    result.after = installedVersion(installed.target);
    if (result.pendingKept || result.after !== a.from) throw new Error(`tamper: package kept=${result.pendingKept}, installed=${result.after}`);
  } else {
    await until("the downloaded update", () => fs.existsSync(path.join(updates, "pending.json")) && fs.existsSync(path.join(updates, "pending.bin")), READY_WAIT);
    result.readyAfterSeconds = Math.round((Date.now() - started) / 1000);
    note(`${name}: update ready after ${result.readyAfterSeconds}s`);
    if (name === "quit") {
      process.kill(app.pid, "SIGTERM");
      await until("the app to quit", () => !alive(app.pid) || null, EXIT_WAIT).catch(() => null);
      await until("the install on quit", () => installedVersion(installed.target) === a.to || null, EXIT_WAIT);
    } else {
      hardStop(match);
      if (PLATFORM !== "windows")
        try {
          process.kill(-app.pid, "SIGKILL");
        } catch {
          undefined;
        }
      await sleep(2000);
      app = launch(installed.program);
      await until("the install at launch", () => installedVersion(installed.target) === a.to || null, EXIT_WAIT * 3);
      result.relaunched = await until("the updated app to run", () => (running(match).length > 0 ? running(match) : null), EXIT_WAIT).catch(() => []);
      note(`${name}: updated app running as ${JSON.stringify(result.relaunched)}`);
      hardStop(match);
    }
    result.after = installedVersion(installed.target);
    result.pendingLeft = fs.existsSync(path.join(updates, "pending.bin"));
    if (result.after !== a.to) throw new Error(`${name}: installed version is ${result.after}`);
  }
  if (PLATFORM !== "windows")
    try {
      process.kill(-app.pid, "SIGKILL");
    } catch {
      undefined;
    }
  result.dataKept = fs.readFileSync(path.join(data, "keep.txt"), "utf8") === keep;
  if (!result.dataKept) throw new Error(`${name}: the data folder lost its contents`);
  results.push(result);
  note(`${name}: ${JSON.stringify(result)}`);
}

function kill(pid) {
  if (PLATFORM === "windows")
    try {
      execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)], { stdio: "ignore" });
    } catch {
      undefined;
    }
  else
    for (const target of [-pid, pid])
      try {
        process.kill(target, "SIGKILL");
      } catch {
        undefined;
      }
}

function stopEverything() {
  for (const pid of launched) kill(pid);
  if (PLATFORM === "windows") {
    let installed = [];
    try {
      installed = running(windowsExe());
    } catch {
      installed = [];
    }
    for (const pid of installed) kill(pid);
    return;
  }
  for (const match of [`${work}/`, `${a.identifier}/`]) for (const pid of running(match)) kill(pid);
}

const deadline = setTimeout(() => {
  note("FAILED: the whole run took too long");
  diagnose();
  stopEverything();
  process.exit(1);
}, 45 * 60_000);

for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stopEverything();
    process.exit(1);
  });

let failed = null;
try {
  for (const name of scenarios) await scenario(name);
} catch (error) {
  failed = error;
  note(`FAILED: ${error.message}`);
  diagnose();
} finally {
  clearTimeout(deadline);
  stopEverything();
  server.close();
  if (PLATFORM === "mac") {
    for (const sub of ["Application Support", "Caches", "WebKit", "HTTPStorages", "Logs"]) fs.rmSync(path.join(os.homedir(), "Library", sub, a.identifier), { recursive: true, force: true });
    fs.rmSync(path.join(os.homedir(), "Library", "Saved Application State", `${a.identifier}.savedState`), { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(work, "result.json"), JSON.stringify({ platform: PLATFORM, from: a.from, to: a.to, package: updateFile, results, requests, log }, null, 2));
}
if (failed) process.exit(1);
console.log(`updater end-to-end passed on ${PLATFORM}: ${results.map((r) => r.scenario).join(", ")}`);
process.exit(0);
