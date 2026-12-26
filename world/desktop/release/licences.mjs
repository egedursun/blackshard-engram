import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, "..");
const world = join(desktop, "..");
export const OUT = join(desktop, "THIRD_PARTY_NOTICES.md");
const LICENCE_FILE = /^(licen[cs]e|copying|notice)([-._].*)?$/i;
const OWNER = /^\s*(copyright\b|\(c\)|©)/i;
const FENCE = "`".repeat(3);

function texts(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => LICENCE_FILE.test(name))
    .sort()
    .map((name) => {
      try {
        return { name, text: readFileSync(join(dir, name), "utf8").replace(/\r/g, "").trim() };
      } catch {
        return null;
      }
    })
    .filter((t) => t && t.text);
}

export function split(text) {
  const owners = [];
  const body = [];
  for (const line of text.split("\n")) {
    if (OWNER.test(line) && line.length < 200 && !/permission|licen[cs]e/i.test(line)) owners.push(line.trim());
    else body.push(line);
  }
  return { body: body.join("\n").replace(/\n{3,}/g, "\n\n").trim(), owners };
}

export function crates(metadata) {
  return metadata.packages
    .filter((p) => p.source && !p.source.startsWith("path+"))
    .map((p) => ({ name: p.name, version: p.version, license: p.license || (p.license_file ? "see file" : "unknown"), home: p.repository || p.homepage || "", dir: dirname(p.manifest_path) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

export function packages(lock, modules) {
  return Object.entries(lock.packages || {})
    .filter(([path, p]) => path.startsWith("node_modules/") && !p.dev && !p.optional && !p.devOptional)
    .map(([path, p]) => {
      const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
      const dir = join(modules, path.slice("node_modules/".length));
      let manifest = {};
      try {
        manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      } catch {
        manifest = {};
      }
      const repo = typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url || "";
      return { name, version: p.version, license: p.license || manifest.license || "unknown", home: manifest.homepage || repo, dir };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

function cell(text) {
  return String(text).replace(/\|/g, "\\|");
}

export function music(catalogue) {
  return [...catalogue.tracks]
    .map((t) => ({ id: t.id, title: t.title, artist: t.artist, kind: t.ambient ? "ambient" : t.genre, licence: t.licence, url: t.licence_url, name: t.licence_name, source: t.source }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title, "en") || a.artist.localeCompare(b.artist, "en"));
}

function musicSection(tracks) {
  if (!tracks.length) return [];
  const out = [
    "## Music",
    "",
    `The app ships ${tracks.length} music tracks in \`music/\`, each by its own artist and under its own licence: Creative Commons licences that allow redistribution with credit, CC0 or the public domain mark. About Engram World lists the same credits. Each recording was re-encoded to Opus and levelled to a common loudness.`,
    "",
    "| Track | Artist | Kind | License | Source |",
    "|---|---|---|---|---|",
  ];
  for (const t of tracks) out.push(`| ${cell(t.title)} | ${cell(t.artist)} | ${cell(t.kind)} | [${cell(t.licence)}](${t.url}) | [source](${t.source}) |`);
  out.push("");
  const licences = new Map();
  for (const t of tracks) licences.set(t.licence, { name: t.name, url: t.url });
  out.push("The licences, in full at their addresses:", "");
  for (const [short, { name, url }] of [...licences].sort((a, b) => a[0].localeCompare(b[0]))) out.push(`- ${short}: [${name}](${url})`);
  out.push("");
  return out;
}

export function effects(catalogue, games = []) {
  const bundled = catalogue.sounds.map((s) => ({ ...s, folder: "sfx/" }));
  const skill = games.map((s) => ({ ...s, folder: "sfx-games/" }));
  return [...bundled, ...skill]
    .map((s) => ({ id: s.id, folder: s.folder, kind: s.category, what: s.what, title: s.title, author: s.author, licence: s.licence, url: s.licence_url, name: s.licence_name, source: s.source }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id, "en") || a.folder.localeCompare(b.folder));
}

function effectsSection(sounds) {
  if (!sounds.length) return [];
  const out = [
    "## Sound effects",
    "",
    `The app ships ${sounds.length} sound effects in \`sfx/\` and the screen's \`sfx-games/\`, each by its own author and under its own licence: CC0, or a Creative Commons licence that allows redistribution with credit. About Engram World lists the same credits. Each recording was trimmed, mixed to mono, levelled and re-encoded to Opus.`,
    "",
    "| Sound | What | Kind | Title | Author | License | Source |",
    "|---|---|---|---|---|---|---|",
  ];
  for (const s of sounds) out.push(`| ${cell(s.folder + s.id)} | ${cell(s.what)} | ${cell(s.kind)} | ${cell(s.title)} | ${cell(s.author)} | [${cell(s.licence)}](${s.url}) | [source](${s.source}) |`);
  out.push("");
  const licences = new Map();
  for (const s of sounds) licences.set(s.licence, { name: s.name, url: s.url });
  out.push("The licences, in full at their addresses:", "");
  for (const [short, { name, url }] of [...licences].sort((a, b) => a[0].localeCompare(b[0]))) out.push(`- ${short}: [${name}](${url})`);
  out.push("");
  return out;
}

export function render(groups, tracks = [], sounds = []) {
  const out = [
    "# Third-party notices",
    "",
    "Engram World is licensed under the Apache License 2.0 (see LICENSE and NOTICE). It is built on the open-source components listed below, each under its own license, and it ships the music tracks listed under Music and the sound effects listed under Sound effects, each under its own licence; nothing here changes those terms. This file is generated by `npm run desktop:licences` from the Rust and npm lock files, `assets/music.json`, `assets/sfx.json` and `src/panel/games/skill3d/sounds.json`.",
    "",
  ];
  const seen = new Map();
  for (const { title, items } of groups) {
    out.push(`## ${title}`, "", "| Component | Version | License |", "|---|---|---|");
    for (const item of items) {
      const home = item.home.replace(/^git\+/, "");
      out.push(`| ${home ? `[${cell(item.name)}](${home})` : cell(item.name)} | ${cell(item.version)} | ${cell(item.license)} |`);
    }
    out.push("");
    for (const item of items) {
      for (const file of texts(item.dir)) {
        const { body, owners } = split(file.text);
        const hash = createHash("sha256").update(body.toLowerCase().replace(/\s+/g, " ")).digest("hex");
        const entry = seen.get(hash) ?? { text: body, users: [], owners: new Set() };
        if (!entry.users.includes(`${item.name} ${item.version}`)) entry.users.push(`${item.name} ${item.version}`);
        for (const owner of owners) entry.owners.add(owner);
        seen.set(hash, entry);
      }
    }
  }
  out.push(...musicSection(tracks));
  out.push(...effectsSection(sounds));
  out.push("## License texts", "");
  for (const { text, users, owners } of [...seen.values()].sort((a, b) => a.users[0].localeCompare(b.users[0]))) {
    out.push(`### ${users.join(", ")}`, "");
    if (owners.size) out.push(...[...owners].sort().map((o) => `- ${o}`), "");
    out.push(FENCE + "text", text.split(FENCE).join("'''"), FENCE, "");
  }
  return out.join("\n").trimEnd() + "\n";
}

export function collect() {
  const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--manifest-path", join(desktop, "Cargo.toml")], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
  const lock = JSON.parse(readFileSync(join(world, "package-lock.json"), "utf8"));
  return [
    { title: "Rust crates (desktop app and world server)", items: crates(metadata) },
    { title: "JavaScript packages (the screen)", items: packages(lock, join(world, "node_modules")) },
  ];
}

export function tracks() {
  return music(JSON.parse(readFileSync(join(world, "assets", "music.json"), "utf8")));
}

export function sounds() {
  const read = (...p) => JSON.parse(readFileSync(join(world, ...p), "utf8"));
  return effects(read("assets", "sfx.json"), read("src", "panel", "games", "skill3d", "sounds.json"));
}

export function generate() {
  const text = render(collect(), tracks(), sounds());
  writeFileSync(OUT, text);
  return text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) generate();
