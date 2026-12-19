import fs from "node:fs";
import path from "node:path";

const CFG_TEST = /#\[cfg\((?:test|all\(test[^)\]]*\))\)\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*([;{])/g;
const CHAR = /^b?'(?:\\u\{[0-9a-fA-F]+\}|\\x[0-9a-fA-F]{2}|\\.|[^\\'\n])'/;

function skipString(s, i) {
  let j = i;
  if (s[j] === "b") j++;
  if (s[j] === "r") {
    j++;
    let hashes = 0;
    while (s[j] === "#") {
      hashes++;
      j++;
    }
    if (s[j] !== '"') return -1;
    const end = s.indexOf('"' + "#".repeat(hashes), j + 1);
    return end < 0 ? s.length : end + 1 + hashes;
  }
  if (s[j] !== '"') return -1;
  j++;
  while (j < s.length) {
    if (s[j] === "\\") j += 2;
    else if (s[j] === '"') return j + 1;
    else j++;
  }
  return s.length;
}

function closingBrace(s, open) {
  let depth = 0;
  let i = open;
  while (i < s.length) {
    const c = s[i];
    if (c === "/" && s[i + 1] === "/") {
      const e = s.indexOf("\n", i);
      i = e < 0 ? s.length : e;
      continue;
    }
    if (c === "/" && s[i + 1] === "*") {
      let d = 1;
      i += 2;
      while (d && i < s.length) {
        if (s[i] === "/" && s[i + 1] === "*") (d++, (i += 2));
        else if (s[i] === "*" && s[i + 1] === "/") (d--, (i += 2));
        else i++;
      }
      continue;
    }
    const prev = s[i - 1] ?? " ";
    if ((c === '"' || c === "r" || c === "b") && !/\w/.test(prev)) {
      const e = skipString(s, i);
      if (e > 0) {
        i = e;
        continue;
      }
    }
    if (c === "'" || (c === "b" && s[i + 1] === "'" && !/\w/.test(prev))) {
      const m = CHAR.exec(s.slice(i, i + 16));
      if (m) {
        i += m[0].length;
        continue;
      }
    }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
    i++;
  }
  return s.length - 1;
}

function lineOf(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

export function rustTestLines(file) {
  const source = fs.readFileSync(file, "utf8");
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") starts.push(i + 1);
  const lines = new Set();
  const files = [];
  for (const m of source.matchAll(CFG_TEST)) {
    if (m[2] === ";") {
      const dir = /^(mod|lib|main)\.rs$/.test(path.basename(file)) ? path.dirname(file) : file.slice(0, -3);
      files.push(path.join(dir, `${m[1]}.rs`), path.join(dir, m[1], "mod.rs"));
      continue;
    }
    const open = m.index + m[0].length - 1;
    const close = closingBrace(source, open);
    for (let n = lineOf(starts, m.index); n <= lineOf(starts, close); n++) lines.add(n);
  }
  return { lines, files };
}

export function dropRustTests(files) {
  const testFiles = new Set();
  for (const [file, hits] of files) {
    if (!file.endsWith(".rs") || !fs.existsSync(file)) continue;
    const { lines, files: declared } = rustTestLines(file);
    for (const n of lines) hits.delete(n);
    for (const d of declared) testFiles.add(path.resolve(d));
  }
  for (const file of testFiles) files.delete(file);
  for (const file of [...files.keys()]) if (/[\\/]tests[\\/][^\\/]+\.rs$/.test(file)) files.delete(file);
  return files;
}
