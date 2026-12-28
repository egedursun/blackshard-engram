import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const LEDGER = "world/chat-copies.json";
export const SCOPE = ["world/src/ui/chat"];

const read = (path) => readFileSync(join(ROOT, path), "utf8");

export function ledger() {
  return JSON.parse(read(LEDGER));
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = posix.join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

export function digest(paths) {
  const h = createHash("sha256");
  for (const p of [paths].flat()) h.update(`${p}\n`).update(read(p));
  return h.digest("hex").slice(0, 16);
}

const TRIES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolveBlackshard(from, spec) {
  const base = spec.startsWith("@/") ? posix.join("src", spec.slice(2)) : posix.join(posix.dirname(from), spec);
  for (const tail of TRIES) {
    const path = `${base}${tail}`;
    if (existsSync(join(ROOT, path)) && statSync(join(ROOT, path)).isFile()) return path;
  }
  return null;
}

function specifier(fromWorld, toWorld) {
  let rel = posix.relative(posix.dirname(fromWorld), toWorld).replace(/\.(tsx?|mjs)$/, "").replace(/\/index$/, "");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

export function adapt(book, pair) {
  let text = read(pair.blackshard);
  for (const a of book.adapters) text = text.replace(new RegExp(a.find, "g"), a.replace);
  const twins = new Map([...book.ports, ...book.copies].flatMap((p) => [p.blackshard].flat().map((b) => [b, p.world])));
  for (const [b, m] of Object.entries(book.modules)) twins.set(b, m.world);
  const missing = [];
  text = text.replace(/((?:from|import)\s*\(?\s*)"((?:@\/|\.)[^"]*)"/g, (whole, lead, spec) => {
    const found = resolveBlackshard(pair.blackshard, spec);
    const twin = found ? twins.get(found) : undefined;
    if (!twin) {
      missing.push(found ?? spec);
      return whole;
    }
    return `${lead}"${specifier(pair.world, twin)}"`;
  });
  return { text, missing };
}

function firstDifference(want, have) {
  const a = want.split("\n");
  const b = have.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return `line ${i + 1}\n  BlackShard (adapted): ${a[i] ?? "<end of file>"}\n  World:                ${b[i] ?? "<end of file>"}`;
  }
  return "";
}

export function check(book = ledger()) {
  const problems = [];
  const listed = new Map();
  const note = (path, where) => {
    if (listed.has(path)) problems.push(`${path} is listed twice (${listed.get(path)} and ${where})`);
    listed.set(path, where);
  };
  for (const p of book.copies) note(p.world, "copies");
  for (const p of book.ports) note(p.world, "ports");
  for (const p of book.worldOnly) note(p.world, "worldOnly");
  for (const dir of SCOPE) for (const path of walk(dir)) if (!listed.has(path)) problems.push(`${path} is not in ${LEDGER}: list it as a copy of a BlackShard file, a reviewed port, or World-only`);
  for (const [path] of listed) if (!existsSync(join(ROOT, path))) problems.push(`${path} is listed in ${LEDGER} but does not exist`);
  for (const a of book.adapters) if (!a.id || !a.reason || typeof a.find !== "string" || typeof a.replace !== "string") problems.push(`adapter ${a.id ?? "?"} needs an id, find, replace and reason`);
  for (const [b, m] of Object.entries(book.modules)) if (!m.reason || !existsSync(join(ROOT, b)) || !existsSync(join(ROOT, m.world))) problems.push(`module mapping ${b} -> ${m.world} needs both files and a reason`);
  for (const p of [...book.ports, ...book.worldOnly]) if (!p.reason) problems.push(`${p.world} needs a reason`);
  for (const only of book.blackshardOnly ?? []) {
    if (!only.reason || !Array.isArray(only.parts) || only.parts.length === 0) {
      problems.push(`BlackShard-only entry ${only.blackshard} needs its parts and a reason`);
      continue;
    }
    if (!existsSync(join(ROOT, only.blackshard))) {
      problems.push(`BlackShard-only parts of ${only.blackshard}, which no longer exists`);
      continue;
    }
    const source = read(only.blackshard);
    for (const part of only.parts) if (!new RegExp(`(function|const|class|let)\\s+${part}\\b`).test(source)) problems.push(`BlackShard-only part ${part} is no longer in ${only.blackshard}`);
  }
  for (const pair of book.copies) {
    if (!existsSync(join(ROOT, pair.blackshard))) {
      problems.push(`${pair.world} copies ${pair.blackshard}, which no longer exists`);
      continue;
    }
    const { text, missing } = adapt(book, pair);
    for (const m of missing) problems.push(`${pair.world}: BlackShard imports ${m}, which has no World counterpart in ${LEDGER}`);
    const have = existsSync(join(ROOT, pair.world)) ? read(pair.world) : "";
    if (text !== have) problems.push(`${pair.world} is no longer a copy of ${pair.blackshard}; run npm run chat:sync, or add a reviewed adapter. First difference at ${firstDifference(text, have)}`);
  }
  for (const port of book.ports) {
    const sources = [port.blackshard].flat();
    const gone = sources.filter((s) => !existsSync(join(ROOT, s)));
    if (gone.length) {
      problems.push(`${port.world} ports ${gone.join(", ")}, which no longer exists`);
      continue;
    }
    if (digest(sources) !== port.pin?.blackshard) problems.push(`BlackShard's ${sources.join(" + ")} changed since World's port ${port.world} was last reviewed: carry the change over, then run npm run chat:pin -- ${port.world}`);
    if (existsSync(join(ROOT, port.world)) && digest(port.world) !== port.pin?.world) problems.push(`World's port ${port.world} changed without a review against ${sources.join(" + ")}: compare it with BlackShard, then run npm run chat:pin -- ${port.world}`);
  }
  return problems;
}

export function sync(book = ledger()) {
  const written = [];
  for (const pair of book.copies) {
    const { text, missing } = adapt(book, pair);
    if (missing.length) throw new Error(`${pair.world}: no World counterpart for ${missing.join(", ")}`);
    const have = existsSync(join(ROOT, pair.world)) ? read(pair.world) : "";
    if (text !== have) {
      writeFileSync(join(ROOT, pair.world), text);
      written.push(pair.world);
    }
  }
  return written;
}

export function pin(paths, book = ledger()) {
  const wanted = new Set(paths.map((p) => (p.startsWith("world/") ? p : posix.join("world", p))));
  const pinned = [];
  for (const port of book.ports) {
    if (wanted.size && !wanted.has(port.world)) continue;
    port.pin = { blackshard: digest([port.blackshard].flat()), world: digest(port.world) };
    pinned.push(port.world);
  }
  writeFileSync(join(ROOT, LEDGER), `${JSON.stringify(book, null, 2)}\n`);
  return pinned;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === "sync") {
    const written = sync();
    console.log(written.length ? `copied from BlackShard: ${written.join(", ")}` : "every copy already matches BlackShard");
    const left = check();
    if (left.length) {
      console.error(left.join("\n"));
      process.exit(1);
    }
  } else if (mode === "pin") {
    console.log(`reviewed: ${pin(rest).join(", ")}`);
  } else {
    const problems = check();
    if (problems.length) {
      console.error(problems.join("\n\n"));
      process.exit(1);
    }
    const book = ledger();
    console.log(`${book.copies.length} copies match BlackShard, ${book.ports.length} ports are reviewed against their BlackShard files, ${book.worldOnly.length} files are World-only, ${book.adapters.length} adapters`);
  }
}

