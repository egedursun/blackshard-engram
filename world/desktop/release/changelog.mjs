import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CHANGELOG = "world/CHANGELOG.md";

export const OPT_OUT_LABEL = "changelog: internal";

export const OPT_OUT_MARKER = /^\s*changelog:\s*internal\s*$/im;

const USER_FACING = [
  /^world\/src\//,
  /^world\/server\/src\//,
  /^world\/desktop\/src\//,
  /^world\/assets\//,
  /^world\/layout\//,
  /^world\/public\//,
  /^world\/index\.html$/,
  /^world\/desktop\/(icons|macos|windows|linux)\//,
  /^world\/desktop\/tauri(\.[a-z]+)?\.conf\.json$/,
  /^world\/desktop\/Info\.plist$/,
];

const NEVER = [/\/tests?\//, /\/e2e(\.rs|\/)/, /\/testkit\//, /\/fixtures\//, /\.(test|spec)\.[cm]?[jt]sx?$/, /(^|\/)tests?\.rs$/, /_tests?\.rs$/];

export function userFacing(file) {
  const path = file.replace(/\\/g, "/");
  return USER_FACING.some((re) => re.test(path)) && !NEVER.some((re) => re.test(path));
}

export function unreleased(text) {
  if (text == null) return null;
  const lines = String(text).replace(/\r/g, "").split("\n");
  const start = lines.findIndex((l) => /^##\s*\[?unreleased\]?\s*$/i.test(l));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end))
    .filter((l) => !/^\[[^\]]+\]:\s*\S+/.test(l))
    .join("\n")
    .trim();
}

export function check({ files, before, after, labels = [], body = "" }) {
  const touched = files.filter(userFacing);
  if (touched.length === 0) return { ok: true, reason: "no user-facing World files changed", touched };
  if (labels.some((l) => l.trim().toLowerCase() === OPT_OUT_LABEL) || OPT_OUT_MARKER.test(body ?? "")) {
    return { ok: true, reason: "marked internal", touched };
  }
  const now = unreleased(after);
  if (now == null) return { ok: false, reason: `${CHANGELOG} has no [Unreleased] section`, touched };
  if (now === (unreleased(before) ?? "")) {
    return {
      ok: false,
      reason: `user-facing World files changed but ${CHANGELOG} [Unreleased] did not. Add a plain-language entry under [Unreleased], or mark an internal-only PR with the "${OPT_OUT_LABEL}" label or a "Changelog: internal" line in its description.`,
      touched,
    };
  }
  return { ok: true, reason: "[Unreleased] updated", touched };
}

function argument(args, name, fallback) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
}

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function show(cwd, ref) {
  try {
    return git(cwd, ["show", `${ref}:${CHANGELOG}`]);
  } catch {
    return null;
  }
}

function event(env) {
  if (!env.GITHUB_EVENT_PATH) return {};
  try {
    const pr = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")).pull_request ?? {};
    return { labels: (pr.labels ?? []).map((l) => l.name), body: pr.body ?? "" };
  } catch {
    return {};
  }
}

export function main(args = process.argv.slice(3), { cwd = process.cwd(), env = process.env } = {}) {
  const root = git(cwd, ["rev-parse", "--show-toplevel"]).trim();
  const base = argument(args, "base", "origin/main");
  const head = argument(args, "head", "HEAD");
  const from = event(env);
  const labels = argument(args, "labels") != null ? argument(args, "labels").split(",").filter(Boolean) : (from.labels ?? []);
  const bodyFile = argument(args, "body-file");
  const body = bodyFile ? readFileSync(bodyFile, "utf8") : (from.body ?? "");
  const files = git(root, ["diff", "--name-only", `${base}...${head}`]).split("\n").filter(Boolean);
  const merge = git(root, ["merge-base", base, head]).trim();
  return check({ files, before: show(root, merge), after: show(root, head), labels, body });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== "check") {
    console.error("usage: changelog.mjs check [--base <ref>] [--head <ref>] [--labels a,b] [--body-file <file>]");
    process.exit(2);
  }
  const result = main();
  const line = `World changelog: ${result.reason}`;
  if (result.ok) console.log(line);
  else {
    console.error(line);
    for (const file of result.touched.slice(0, 10)) console.error(`  ${file}`);
    process.exit(1);
  }
}
