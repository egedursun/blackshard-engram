import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PLATFORMS = [
  { key: "darwin-aarch64", match: (name) => name.endsWith(".app.tar.gz") },
  { key: "linux-x86_64", match: (name) => name.endsWith(".AppImage") },
  { key: "windows-x86_64", match: (name) => name.endsWith("-setup.exe") },
];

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
    if (found[platform.key]) throw new Error(`two update packages for ${platform.key}: ${found[platform.key].name} and ${name}`);
    found[platform.key] = { name, signature: signature.trim(), url: assetUrl(repo, tag, name) };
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
  const notes = argument(args, "notes", "");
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

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
