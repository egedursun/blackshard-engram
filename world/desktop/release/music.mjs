import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const MUSIC_TAG = "world-music";

export function assetOf(track) {
  return `${track.sha256}.opus`;
}

export function checked(manifest, dir, read = (file) => readFileSync(file)) {
  return manifest.tracks.map((t) => {
    const file = join(dir, `${t.id}.opus`);
    const sha = createHash("sha256").update(read(file)).digest("hex");
    if (sha !== t.sha256) throw new Error(`${t.id}.opus does not match its sha256 in the manifest`);
    return { file, name: assetOf(t) };
  });
}

export function missing(files, present) {
  const have = new Set(present);
  return files.filter((f) => !have.has(f.name));
}

function argument(args, name, fallback) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
}

export function main(args = process.argv.slice(2), gh = (a) => execFileSync("gh", a, { encoding: "utf8" })) {
  const manifest = JSON.parse(readFileSync(argument(args, "manifest"), "utf8"));
  const tag = argument(args, "tag", MUSIC_TAG);
  const files = checked(manifest, argument(args, "dir"));
  let present = [];
  try {
    present = gh(["release", "view", tag, "--json", "assets", "--jq", ".assets[].name"]).split("\n").filter(Boolean);
  } catch {
    gh([
      "release",
      "create",
      tag,
      "--prerelease",
      "--latest=false",
      "--title",
      "Engram World music",
      "--notes",
      "The Engram World app downloads its music from this release, one file per track, named by its sha256.",
    ]);
  }
  const upload = missing(files, present);
  if (upload.length === 0) return [];
  const staged = mkdtempSync(join(tmpdir(), "world-music-"));
  const paths = upload.map((f) => {
    const path = join(staged, f.name);
    copyFileSync(f.file, path);
    return path;
  });
  gh(["release", "upload", tag, ...paths]);
  gh(["release", "edit", tag, "--prerelease", "--latest=false"]);
  return upload.map((f) => f.name);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sent = main();
  console.log(`uploaded ${sent.length} music files`);
}
