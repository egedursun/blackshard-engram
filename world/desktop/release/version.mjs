import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const WORLD = join(here, "..", "..");

export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

const MANIFESTS = [
  { file: "server/Cargo.toml", crate: "engram-world-server" },
  { file: "desktop/Cargo.toml", crate: "engram-world-desktop" },
];

const LOCKS = [
  { file: "server/Cargo.lock", crates: ["engram-world-server"] },
  { file: "desktop/Cargo.lock", crates: ["engram-world-desktop", "engram-world-server"] },
];

const PACKAGE_VERSION = /^(\[package\][^[]*?\nversion = ")([^"]*)(")/;

function lockPattern(crate) {
  return new RegExp(`(\\[\\[package\\]\\]\\nname = "${crate.replace(/[-]/g, "\\-")}"\\nversion = ")([^"]*)(")`);
}

function read(root, file) {
  return readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");
}

export function source(root = WORLD) {
  return JSON.parse(read(root, "package.json")).version;
}

export function versions(root = WORLD) {
  const out = [];
  const lock = JSON.parse(read(root, "package-lock.json"));
  out.push({ where: "package-lock.json", version: lock.version });
  out.push({ where: "package-lock.json packages[\"\"]", version: lock.packages?.[""]?.version });
  for (const { file } of MANIFESTS) out.push({ where: file, version: read(root, file).match(PACKAGE_VERSION)?.[2] });
  for (const { file, crates } of LOCKS) {
    const text = read(root, file);
    for (const crate of crates) out.push({ where: `${file} ${crate}`, version: text.match(lockPattern(crate))?.[2] });
  }
  const tauri = JSON.parse(read(root, "desktop/tauri.conf.json"));
  out.push({ where: "desktop/tauri.conf.json", version: tauri.version === "../package.json" ? source(root) : tauri.version });
  return out;
}

export function check(root = WORLD) {
  const version = source(root);
  const problems = [];
  if (typeof version !== "string" || !SEMVER.test(version)) problems.push(`package.json version ${JSON.stringify(version)} is not a SemVer version`);
  for (const v of versions(root)) {
    if (v.version !== version) problems.push(`${v.where} has ${v.version ?? "no version"}, package.json has ${version}`);
  }
  return { version, problems };
}

export function sync(root = WORLD) {
  const version = source(root);
  if (!SEMVER.test(version)) throw new Error(`package.json version ${JSON.stringify(version)} is not a SemVer version`);
  const lockFile = join(root, "package-lock.json");
  const lock = JSON.parse(read(root, "package-lock.json"));
  lock.version = version;
  if (lock.packages?.[""]) lock.packages[""].version = version;
  writeFileSync(lockFile, JSON.stringify(lock, null, 2) + "\n");
  for (const { file } of MANIFESTS) {
    const text = read(root, file);
    if (!PACKAGE_VERSION.test(text)) throw new Error(`${file} has no [package] version`);
    writeFileSync(join(root, file), text.replace(PACKAGE_VERSION, `$1${version}$3`));
  }
  for (const { file, crates } of LOCKS) {
    let text = read(root, file);
    for (const crate of crates) {
      const re = lockPattern(crate);
      if (!re.test(text)) throw new Error(`${file} has no ${crate} package`);
      text = text.replace(re, `$1${version}$3`);
    }
    writeFileSync(join(root, file), text);
  }
  return version;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode] = process.argv.slice(2);
  if (mode === "sync") {
    console.log(`Engram World ${sync()} written to package-lock.json, the Cargo manifests and the Cargo lock files`);
  } else if (mode === "check") {
    const { version, problems } = check();
    if (problems.length) {
      for (const p of problems) console.error(p);
      console.error("Run `npm version <version> --no-git-tag-version` in world/, or `node desktop/release/version.mjs sync` after editing package.json.");
      process.exit(1);
    }
    console.log(`Engram World ${version}: every version matches package.json`);
  } else {
    console.error("usage: node desktop/release/version.mjs check|sync");
    process.exit(2);
  }
}
