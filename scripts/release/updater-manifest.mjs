import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KINDS = [
  { os: "darwin", installer: "app", match: /\.app\.tar\.gz$/ },
  { os: "windows", installer: "nsis", match: /-setup\.exe$/ },
  { os: "linux", installer: "appimage", match: /\.AppImage$/ },
];

const ARCHES = [
  [/(^|[_.-])(aarch64|arm64)([_.-]|$)/i, "aarch64"],
  [/(^|[_.-])(x64|x86_64|amd64)([_.-]|$)/i, "x86_64"],
];

const HOST_ARCH = process.arch === "arm64" ? "aarch64" : "x86_64";

export function platformsOf(name, fallbackArch = HOST_ARCH) {
  const kind = KINDS.find((k) => k.match.test(name));
  if (!kind) return [];
  const arch = ARCHES.find(([re]) => re.test(name))?.[1] ?? fallbackArch;
  return [`${kind.os}-${arch}`, `${kind.os}-${arch}-${kind.installer}`];
}

export function assemble({ version, notes, base, files, date = new Date().toISOString() }) {
  const platforms = {};
  for (const { name, signature } of files) {
    for (const key of platformsOf(name)) platforms[key] = { signature: signature.trim(), url: `${base.replace(/\/$/, "")}/${encodeURIComponent(name)}` };
  }
  return { version: version.replace(/^v/, ""), notes: notes ?? "", pub_date: date, platforms };
}

export function changelogSection(text, version) {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((l) => l.startsWith(`## [${version.replace(/^v/, "")}]`));
  if (head < 0) return "";
  const rest = lines.slice(head + 1);
  const end = rest.findIndex((l) => l.startsWith("## ["));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

function localFiles(dir) {
  return fs
    .readdirSync(dir)
    .filter((name) => platformsOf(name).length > 0 && fs.existsSync(path.join(dir, `${name}.sig`)))
    .map((name) => ({ name, signature: fs.readFileSync(path.join(dir, `${name}.sig`), "utf8") }));
}

async function github(url, init = {}) {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, "X-GitHub-Api-Version": "2022-11-28", ...init.headers } });
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${response.status} ${await response.text()}`);
  return response;
}

async function releaseFiles(repo, id) {
  const assets = await (await github(`https://api.github.com/repos/${repo}/releases/${id}/assets?per_page=100`, { headers: { Accept: "application/vnd.github+json" } })).json();
  const byName = new Map(assets.map((a) => [a.name, a]));
  const files = [];
  for (const asset of assets) {
    const sig = byName.get(`${asset.name}.sig`);
    if (!sig || platformsOf(asset.name).length === 0) continue;
    const signature = await (await github(`https://api.github.com/repos/${repo}/releases/assets/${sig.id}`, { headers: { Accept: "application/octet-stream" } })).text();
    files.push({ name: asset.name, signature });
  }
  return { files, existing: byName.get("latest.json") };
}

async function publish(repo, id, manifest, existing) {
  if (existing) await github(`https://api.github.com/repos/${repo}/releases/assets/${existing.id}`, { method: "DELETE" });
  await github(`https://uploads.github.com/repos/${repo}/releases/${id}/assets?name=latest.json`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(manifest, null, 2) });
}

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i].replace(/^--/, "");
    out[key] = argv[i + 1];
    i += 1;
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const version = a.version;
  if (!version) throw new Error("usage: updater-manifest.mjs --version <x.y.z> (--dir <folder> --base <url> --out <file> | --repo <owner/name> --release <id> --tag <tag>) [--changelog <file>] [--require <os,os>]");
  const notes = a.changelog ? changelogSection(fs.readFileSync(a.changelog, "utf8"), version) : "";
  const remote = a.repo && a.release;
  const { files, existing } = remote ? await releaseFiles(a.repo, a.release) : { files: localFiles(a.dir), existing: null };
  const base = remote ? `https://github.com/${a.repo}/releases/download/${a.tag ?? `v${version}`}` : a.base;
  const manifest = assemble({ version, notes, base, files });
  const missing = (a.require ?? "").split(",").filter(Boolean).filter((os) => !Object.keys(manifest.platforms).some((key) => key.startsWith(`${os}-`)));
  if (missing.length) throw new Error(`the updater manifest has no package for ${missing.join(", ")}`);
  if (remote) await publish(a.repo, a.release, manifest, existing);
  else fs.writeFileSync(a.out, JSON.stringify(manifest, null, 2));
  console.log(`latest.json ${manifest.version}: ${Object.keys(manifest.platforms).sort().join(", ")}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
