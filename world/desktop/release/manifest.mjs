import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PLATFORMS = [
  { keys: ["darwin-aarch64-app", "darwin-aarch64"], match: (name) => name.endsWith(".app.tar.gz") },
  { keys: ["linux-x86_64-appimage", "linux-x86_64"], match: (name) => name.endsWith(".AppImage") },
  { keys: ["linux-x86_64-deb"], match: (name) => name.endsWith(".deb") },
  { keys: ["linux-x86_64-rpm"], match: (name) => name.endsWith(".rpm") },
  { keys: ["windows-x86_64-nsis", "windows-x86_64"], match: (name) => name.endsWith("-setup.exe") },
  { keys: ["windows-x86_64-msi"], match: (name) => name.endsWith(".msi") },
];

export const REQUIRED = ["darwin-aarch64-app", "darwin-aarch64", "linux-x86_64-appimage", "linux-x86_64", "windows-x86_64-nsis", "windows-x86_64"];

export const LATEST_TAG = "world-latest";

export function assetName(name) {
  return name.replace(/ /g, ".");
}

export function assetUrl(repo, tag, name) {
  return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName(name))}`;
}

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

export function platforms(files, { repo, tag, readSignature }) {
  const found = {};
  for (const file of files) {
    const name = basename(file);
    const platform = PLATFORMS.find((p) => p.match(name));
    if (!platform) continue;
    const signature = readSignature(file);
    if (!signature) continue;
    for (const key of platform.keys) {
      if (found[key]) throw new Error(`two update packages for ${key}: ${found[key].name} and ${name}`);
      found[key] = { name, signature: signature.trim(), url: assetUrl(repo, tag, name) };
    }
  }
  return found;
}

export function manifest({ version, notes, date, found, require = [] }) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`not a version: ${version}`);
  const missing = require.filter((key) => !found[key]);
  if (missing.length) throw new Error(`missing update packages for ${missing.join(", ")}`);
  const out = {};
  for (const [key, { signature, url }] of Object.entries(found)) out[key] = { signature, url };
  return { version, notes: notes ?? "", pub_date: date.toISOString(), platforms: out };
}

export function changelogSection(text, version) {
  const lines = String(text).replace(/\r/g, "").split("\n");
  const head = new RegExp(`^##\\s*\\[?${version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]?(\\s|$)`);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end))
    .filter((l) => !/^\[[^\]]+\]:\s*\S+/.test(l))
    .join("\n")
    .trim();
}

export const WINDOWS_NOTE =
  "Windows installers are not code-signed yet, so Windows SmartScreen may warn the first time; choose More info, then Run anyway. / Windows paketleri henüz imzalı değil; SmartScreen ilk açılışta uyarabilir, Ek bilgi ve ardından Yine de çalıştır'ı seç.";

export function releaseNotes(text, version) {
  const section = changelogSection(text, version);
  if (!section) throw new Error(`world/CHANGELOG.md has no section for ${version}`);
  return `${section}\n\n${WINDOWS_NOTE}`;
}

export function tagFor(version) {
  return `world-v${version}`;
}

function argument(args, name, fallback) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
}

export function main(args = process.argv.slice(2)) {
  const version = argument(args, "version");
  const repo = argument(args, "repo");
  const dir = argument(args, "dir");
  const out = argument(args, "out", "latest.json");
  const tag = argument(args, "tag", tagFor(version));
  const require = (argument(args, "require", "") || "").split(",").filter(Boolean);
  const changelog = argument(args, "changelog");
  const notes = changelog ? changelogSection(readFileSync(changelog, "utf8"), version) : argument(args, "notes", "");
  const files = walk(dir);
  const readSignature = (file) => {
    try {
      return readFileSync(`${file}.sig`, "utf8");
    } catch {
      return null;
    }
  };
  const found = platforms(files, { repo, tag, readSignature });
  const written = manifest({ version, notes, date: new Date(), found, require });
  writeFileSync(out, `${JSON.stringify(written, null, 2)}\n`);
  return written;
}

export function notesMain(args = process.argv.slice(3)) {
  const version = argument(args, "version");
  const changelog = argument(args, "changelog");
  process.stdout.write(releaseNotes(readFileSync(changelog, "utf8"), version));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "notes") notesMain();
  else main();
}
