import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { mergeLcov, readLcov, summarize, writeSummary } from "./lcov.mjs";
import { dropRustTests } from "./rust-tests.mjs";

const root = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const target = process.env.CARGO_TARGET_DIR ? path.resolve(process.env.CARGO_TARGET_DIR) : path.join(root, "src-tauri", "target");
const covTarget = path.join(target, "llvm-cov-target");
const coverageRoot = path.join(root, "coverage");
const tmpRoot = path.join(target, "test-tmp");
const node = process.execPath;
const vitest = path.join(root, "node_modules", "vitest", "vitest.mjs");
const playwright = path.join(root, "node_modules", "@playwright", "test", "cli.js");

const PACKAGES = [
  { name: "src-tauri", dir: "src-tauri", targets: ["--lib"] },
  { name: "collective-protocol", dir: "crates/collective-protocol" },
  { name: "relay", dir: "crates/relay" },
  { name: "winbox", dir: "crates/winbox" },
];

const COMMANDS = ["unit", "integration", "unit-integration", "e2e", "all", "coverage", "live", "clean"];
const USAGE = `usage: node scripts/test/run.mjs <${COMMANDS.join("|")}> [--backend|--frontend] [--lenient-tmp] [--all] [--fail-under=<percent>]`;

const args = process.argv.slice(2);
const command = args.find((a) => !a.startsWith("--"));
const flag = (name) => args.includes(`--${name}`);
if (!command || !COMMANDS.includes(command)) {
  console.error(USAGE);
  process.exit(2);
}
const failUnder = (() => {
  const given = args.find((a) => a.startsWith("--fail-under="));
  if (!given) return null;
  const value = Number(given.slice("--fail-under=".length));
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    console.error(USAGE);
    process.exit(2);
  }
  return value;
})();
const PROVIDER_SECRET = /(^|_)(API_KEY|AUTH_TOKEN|OAUTH_TOKEN|ACCESS_TOKEN|SECRET_ACCESS_KEY|BEARER_TOKEN[A-Z_]*)$|^(HF_TOKEN|HUGGING_FACE_HUB_TOKEN|GITHUB_TOKEN|GH_TOKEN)$/;
if (command !== "live") {
  const removed = Object.keys(process.env).filter((name) => PROVIDER_SECRET.test(name)).sort();
  for (const name of removed) delete process.env[name];
  if (removed.length) console.log(`tests run without ${removed.join(", ")} from this shell`);
}
const sides = flag("backend") && !flag("frontend") ? ["backend"] : flag("frontend") && !flag("backend") ? ["frontend"] : ["backend", "frontend"];
const timings = [];
const tty = process.stdout.isTTY;

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

function prefixer(tag, stream, onJson = null) {
  let rest = "";
  const emit = (line) => {
    if (onJson && line.startsWith('{"reason":')) {
      try {
        onJson(JSON.parse(line));
        return;
      } catch {}
    }
    stream.write(tag ? `${tag} ${line}\n` : `${line}\n`);
  };
  return {
    write(chunk) {
      const text = rest + chunk.toString();
      const lines = text.split(/\r?\n/);
      rest = lines.pop() ?? "";
      for (const line of lines) emit(line);
    },
    end() {
      if (rest) emit(rest);
      rest = "";
    },
  };
}

function exec(label, cmd, argv, { cwd = root, env = {}, tag = null, allowFail = false, onJson = null } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd, argv, {
      cwd,
      env: { ...process.env, ...(tty ? { CARGO_TERM_COLOR: "always", FORCE_COLOR: "1" } : {}), ...env },
      stdio: tag ? ["ignore", "pipe", "pipe"] : onJson ? ["ignore", "pipe", "inherit"] : "inherit",
      windowsHide: true,
    });
    if (tag || onJson) {
      const out = prefixer(tag, process.stdout, onJson);
      const err = tag ? prefixer(tag, process.stderr) : null;
      child.stdout.on("data", (d) => out.write(d));
      child.stderr?.on("data", (d) => err.write(d));
      child.on("close", () => {
        out.end();
        err?.end();
      });
    }
    child.on("error", (error) => {
      timings.push({ label, ms: Date.now() - started, ok: false });
      console.error(`${label}: ${error.message}`);
      resolve(false);
    });
    child.on("close", (code, signal) => {
      const ok = code === 0;
      if (signal) console.error(`${label}: stopped by ${signal}`);
      timings.push({ label, ms: Date.now() - started, ok: ok || allowFail });
      resolve(ok);
    });
  });
}

function ensureCargo() {
  const probe = spawnSync("cargo", ["--version"], { stdio: "ignore", windowsHide: true });
  if (probe.status === 0) return;
  const which = spawnSync("rustup", ["which", "cargo"], { encoding: "utf8", windowsHide: true });
  if (which.status === 0 && which.stdout.trim()) {
    process.env.PATH = `${path.dirname(which.stdout.trim())}${path.delimiter}${process.env.PATH}`;
    return;
  }
  console.error("cargo was not found; install Rust from https://rustup.rs");
  process.exit(1);
}

function ensureCargoTool(sub, crate) {
  const probe = spawnSync("cargo", [sub, "--version"], { stdio: "ignore", windowsHide: true });
  if (probe.status === 0) return;
  console.log(`installing ${crate}`);
  const install = spawnSync("cargo", ["install", "--locked", crate], { stdio: "inherit", windowsHide: true });
  if (install.status !== 0) {
    console.error(`could not install ${crate}`);
    process.exit(1);
  }
}

function ensureBackendTools() {
  ensureCargo();
  ensureCargoTool("llvm-cov", "cargo-llvm-cov");
  ensureCargoTool("nextest", "cargo-nextest");
  const llvm = spawnSync("rustup", ["component", "list", "--installed"], { encoding: "utf8", windowsHide: true });
  if (llvm.status === 0 && !/llvm-tools/.test(llvm.stdout)) spawnSync("rustup", ["component", "add", "llvm-tools-preview"], { stdio: "inherit", windowsHide: true });
}

function ensureFrontendTools() {
  if (fs.existsSync(vitest)) return;
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const install = spawnSync(npm, ["ci", "--no-audit", "--no-fund"], { cwd: root, stdio: "inherit", shell: process.platform === "win32", windowsHide: true });
  if (install.status !== 0) process.exit(1);
}

function removeBuildLeftovers() {
  for (const profile of ["debug", "release"]) {
    const base = path.join(covTarget, profile);
    fs.rmSync(path.join(base, "incremental"), { recursive: true, force: true });
    const build = path.join(base, "build");
    if (!fs.existsSync(build)) continue;
    for (const crate of fs.readdirSync(build)) {
      const crateDir = path.join(build, crate);
      if (!fs.statSync(crateDir).isDirectory()) continue;
      for (const hash of fs.readdirSync(crateDir)) {
        const out = path.join(crateDir, hash, "out");
        if (!fs.existsSync(out) || !fs.statSync(out).isDirectory()) continue;
        for (const name of fs.readdirSync(out)) {
          if (name.endsWith(".rcgu.o")) fs.rmSync(path.join(out, name), { force: true });
        }
      }
    }
  }
}

const HASHED = /^(.+)-[0-9a-f]{16}(\.exe)?$/;

function dropStaleTestBinaries(current) {
  const keep = new Set(current.map((file) => path.resolve(file)).filter((file) => file.startsWith(covTarget + path.sep)));
  for (const exe of keep) {
    const stem = HASHED.exec(path.basename(exe))?.[1];
    if (!stem) continue;
    const dir = path.dirname(exe);
    const unitDirs = path.basename(dir) === "out" ? path.dirname(path.dirname(dir)) : null;
    const dirs = unitDirs ? fs.readdirSync(unitDirs).map((hash) => path.join(unitDirs, hash, "out")) : [dir];
    for (const d of dirs) {
      if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) continue;
      for (const name of fs.readdirSync(d)) {
        const file = path.join(d, name);
        if (keep.has(file) || HASHED.exec(name)?.[1] !== stem || !fs.statSync(file).isFile()) continue;
        fs.rmSync(file, { force: true });
      }
    }
  }
}

function removeProfiles() {
  if (!fs.existsSync(covTarget)) return;
  for (const name of fs.readdirSync(covTarget)) {
    if (name.endsWith(".profraw") || name.endsWith(".profdata")) fs.rmSync(path.join(covTarget, name), { force: true });
  }
  removeBuildLeftovers();
}

function toolTmp(side) {
  const dir = path.join(coverageRoot, ".tmp", `${side}-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return { dir, env: { TMPDIR: dir, TMP: dir, TEMP: dir } };
}

function dropToolTmp(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  const parent = path.dirname(dir);
  if (fs.existsSync(parent) && fs.readdirSync(parent).length === 0) fs.rmSync(parent, { recursive: true, force: true });
}

function freshTmp(side) {
  const dir = path.join(tmpRoot, `${side}-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return { dir, env: { TMPDIR: dir, TMP: dir, TEMP: dir } };
}

const BUILD_LEFTOVER = /^\.tmp\w{6}.*\.(a|o|rlib|rmeta)$|^MSBuildTemp[0-9a-f]{32}$/;

function filesIn(dir, limit) {
  const out = [];
  const walk = (at) => {
    if (out.length >= limit) return;
    let entries;
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= limit) return;
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(dir, full));
    }
  };
  walk(dir);
  return out;
}

function sweepTmp(side, dir) {
  const left = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((name) => !BUILD_LEFTOVER.test(name));
  const samples = left.slice(0, 3).map((name) => `${name}: ${filesIn(path.join(dir, name), 8).join(", ") || "(empty)"}`);
  fs.rmSync(dir, { recursive: true, force: true });
  if (fs.existsSync(tmpRoot) && fs.readdirSync(tmpRoot).length === 0) fs.rmSync(tmpRoot, { recursive: true, force: true });
  if (!left.length) return true;
  const shown = left.join(", ");
  const lenient = flag("lenient-tmp");
  const say = lenient ? console.warn : console.error;
  say(`[${side}] tests left ${left.length} temporary entr${left.length === 1 ? "y" : "ies"} behind (removed${lenient ? "" : "; failing the run, use crate::testing::TempDir or pass --lenient-tmp"}): ${shown}`);
  for (const sample of samples) say(`[${side}]   ${sample}`);
  return lenient;
}

const FILTERS = {
  unit: "test-unit",
  integration: "test-integration",
  "unit-integration": "test-unit-integration",
  live: "test-live",
};

function openSearchUrl() {
  return (process.env.BLACKSHARD_TEST_OPENSEARCH_URL || process.env.TEST_OPENSEARCH_URL || "").trim();
}

async function backendRun(kind, tag) {
  ensureBackendTools();
  removeProfiles();
  const tmp = freshTmp("backend");
  const coverage = kind === "coverage";
  const alias = FILTERS[coverage ? "unit-integration" : kind];
  const parts = path.join(coverageRoot, "backend", "parts");
  if (coverage) {
    fs.rmSync(path.join(coverageRoot, "backend"), { recursive: true, force: true });
    fs.mkdirSync(parts, { recursive: true });
  }
  const env = { ...tmp.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0" };
  const search = openSearchUrl();
  if (search) {
    Object.assign(env, { BLACKSHARD_TEST_OPENSEARCH_URL: search, BLACKSHARD_TEST_OPENSEARCH: search });
    console.log(`[backend] OpenSearch tests run against ${search}`);
  } else if (kind !== "unit") {
    console.log("[backend] skipped: no OpenSearch — tests that index into OpenSearch return without checking; set TEST_OPENSEARCH_URL (or BLACKSHARD_TEST_OPENSEARCH_URL) to run them");
  }
  let ok = true;
  const reported = [];
  for (const pkg of PACKAGES) {
    if (kind === "live" && pkg.name !== "src-tauri") continue;
    const manifest = path.join(root, pkg.dir, "Cargo.toml");
    const built = [];
    const onJson = coverage ? (msg) => msg.reason === "compiler-artifact" && msg.profile?.test && msg.executable && built.push(msg.executable) : null;
    const argv = [alias, "--manifest-path", manifest, ...(pkg.targets ?? []), ...(coverage ? ["--cargo-message-format", "json-render-diagnostics"] : [])];
    const passed = await exec(`backend ${kind} ${pkg.name}`, "cargo", argv, { cwd: path.join(root, pkg.dir), env, tag, onJson });
    ok = passed && ok;
    if (coverage) {
      dropStaleTestBinaries(built);
      const out = path.join(parts, `${pkg.name}.lcov`);
      const made = await exec(`backend report ${pkg.name}`, "cargo", ["llvm-cov", "report", "--manifest-path", manifest, "--lcov", "--output-path", out], { cwd: path.join(root, pkg.dir), env, tag, allowFail: true });
      if (made && fs.existsSync(out)) reported.push(out);
    }
    removeProfiles();
  }
  ok = sweepTmp("backend", tmp.dir) && ok;
  if (coverage) {
    const merged = path.join(coverageRoot, "backend", "lcov.info");
    mergeLcov(reported, merged, root, dropRustTests);
    fs.rmSync(parts, { recursive: true, force: true });
    const summary = summarize(readLcov(merged, root), root);
    writeSummary(summary, path.join(coverageRoot, "backend"), "backend");
  }
  return ok;
}

async function backendE2e(tag) {
  const server = process.env.BLACKSHARD_COLLECTIVE_URL;
  const mailpit = process.env.BLACKSHARD_E2E_MAILPIT_URL;
  if (!server || !mailpit) {
    console.log("[backend] e2e skipped: set BLACKSHARD_COLLECTIVE_URL and BLACKSHARD_E2E_MAILPIT_URL to a throwaway Collective server and its Mailpit API");
    return true;
  }
  if (/:7900\b/.test(server)) {
    console.error("[backend] e2e refused: 7900 is the development server");
    return false;
  }
  ensureBackendTools();
  removeProfiles();
  const tmp = freshTmp("backend-e2e");
  const manifest = path.join(root, "src-tauri", "Cargo.toml");
  const ok = await exec("backend e2e src-tauri", "cargo", ["llvm-cov", "nextest", "--no-report", "--locked", "--manifest-path", manifest, "--lib", "--run-ignored", "only", "-E", "test(/^collective::tests::/)", "--test-threads", "1"], { cwd: path.join(root, "src-tauri"), env: { ...tmp.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0" }, tag });
  removeProfiles();
  return sweepTmp("backend", tmp.dir) && ok;
}

async function frontendRun(kind, tag) {
  ensureFrontendTools();
  const tmp = toolTmp("frontend");
  let argv;
  const env = { ...tmp.env };
  if (kind === "unit") argv = ["run", "--project", "unit"];
  else if (kind === "integration") argv = ["run", "--project", "integration", "--project", "layout", "--passWithNoTests"];
  else if (kind === "unit-integration") argv = ["run", "--passWithNoTests"];
  else if (kind === "coverage") {
    const dir = path.join(coverageRoot, "frontend");
    fs.rmSync(dir, { recursive: true, force: true });
    env.BLACKSHARD_COVERAGE_DIR = dir;
    argv = ["run", "--passWithNoTests", "--coverage"];
  } else return true;
  let ok = await exec(`frontend ${kind}`, node, [vitest, ...argv], { env, tag });
  dropToolTmp(tmp.dir);
  if (kind === "coverage") {
    const dir = path.join(coverageRoot, "frontend");
    const lcov = path.join(dir, "lcov.info");
    if (fs.existsSync(lcov)) {
      for (const name of fs.readdirSync(dir)) if (name !== "lcov.info") fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      writeSummary(summarize(readLcov(lcov, root), root), dir, "frontend");
    }
  }
  return ok;
}

function ensureBrowser() {
  const install = spawnSync(node, [playwright, "install", "chromium", "webkit"], { cwd: root, stdio: "inherit", windowsHide: true });
  if (install.status !== 0) process.exit(1);
}

async function frontendE2e(tag) {
  ensureFrontendTools();
  ensureBrowser();
  const tmp = freshTmp("frontend-e2e");
  const ok = await exec("frontend e2e", node, [playwright, "test", "-c", path.join(root, "e2e", "playwright.config.ts")], { env: { ...tmp.env, PWTEST_CACHE_DIR: path.join(root, "node_modules", ".cache", "playwright"), NODE_COMPILE_CACHE: path.join(root, "node_modules", ".cache", "node-compile") }, tag });
  return sweepTmp("frontend", tmp.dir) && ok;
}

function clean() {
  fs.rmSync(coverageRoot, { recursive: true, force: true });
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  fs.rmSync(path.join(root, "e2e", ".results"), { recursive: true, force: true });
  removeProfiles();
  if (flag("all")) fs.rmSync(covTarget, { recursive: true, force: true });
  console.log(`removed coverage, test temp files${flag("all") ? " and the test build cache" : ""}`);
}

async function side(name, kind, tag) {
  if (name === "backend") {
    if (kind === "e2e") return backendE2e(tag);
    if (kind === "all") {
      const passed = await backendRun("unit-integration", tag);
      return (await backendE2e(tag)) && passed;
    }
    return backendRun(kind, tag);
  }
  if (kind === "live") return true;
  if (kind === "e2e") return frontendE2e(tag);
  if (kind === "all") {
    const passed = await frontendRun("unit-integration", tag);
    return (await frontendE2e(tag)) && passed;
  }
  return frontendRun(kind, tag);
}

async function main() {
  if (command === "clean") {
    clean();
    return 0;
  }
  const started = Date.now();
  const parallel = sides.length > 1 && command !== "e2e" && command !== "all";
  let results;
  if (parallel) {
    results = await Promise.all(sides.map((s) => side(s, command, `[${s}]`)));
  } else {
    results = [];
    for (const s of sides) results.push(await side(s, command, null));
  }
  if (command === "coverage" && failUnder !== null) {
    for (const s of sides) {
      const file = path.join(coverageRoot, s, "summary.json");
      if (!fs.existsSync(file)) {
        console.error(`\n${s} coverage: no report, so the ${failUnder}% floor cannot be checked`);
        results.push(false);
        continue;
      }
      const { percent } = JSON.parse(fs.readFileSync(file, "utf8")).total;
      const ok = percent >= failUnder;
      (ok ? console.log : console.error)(`\n${s} coverage ${percent}% ${ok ? "meets" : "is below"} the ${failUnder}% floor`);
      if (!ok) results.push(false);
    }
  }
  if (command === "coverage" && sides.length > 1) {
    const merged = path.join(coverageRoot, "combined", "lcov.info");
    fs.rmSync(path.dirname(merged), { recursive: true, force: true });
    const missing = sides.filter((s) => !fs.existsSync(path.join(coverageRoot, s, "lcov.info")));
    if (missing.length) {
      console.error(`\nno combined coverage: the ${missing.join(" and ")} report is missing, so a combined number would only repeat the other side`);
      results.push(false);
    } else {
      mergeLcov(sides.map((s) => path.join(coverageRoot, s, "lcov.info")), merged, root);
      writeSummary(summarize(readLcov(merged, root), root), path.dirname(merged), "combined");
    }
  }
  console.log("\ntimings");
  for (const t of timings) console.log(`  ${t.ok ? "ok  " : "FAIL"} ${seconds(t.ms).padStart(7)}  ${t.label}`);
  console.log(`  total ${seconds(Date.now() - started)}`);
  return results.every(Boolean) ? 0 : 1;
}

process.exitCode = await main();
