import fs from "node:fs";
import path from "node:path";

export function readLcov(file, base = process.cwd()) {
  const files = new Map();
  if (!fs.existsSync(file)) return files;
  let current = null;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("SF:")) {
      const name = path.resolve(base, line.slice(3));
      current = files.get(name) ?? new Map();
      files.set(name, current);
    } else if (line.startsWith("DA:") && current) {
      const [no, hits] = line.slice(3).split(",");
      const n = Number(no);
      current.set(n, Math.max(current.get(n) ?? 0, Number(hits) || 0));
    } else if (line === "end_of_record") {
      current = null;
    }
  }
  return files;
}

export function mergeLcov(inputs, output, root, filter = (files) => files) {
  const merged = new Map();
  for (const input of inputs) {
    for (const [file, lines] of filter(readLcov(input, root))) {
      if (!file.startsWith(root)) continue;
      const into = merged.get(file) ?? new Map();
      for (const [n, hits] of lines) into.set(n, (into.get(n) ?? 0) + hits);
      merged.set(file, into);
    }
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const out = [];
  for (const file of [...merged.keys()].sort()) {
    const lines = merged.get(file);
    out.push("TN:", `SF:${file}`);
    let hit = 0;
    for (const n of [...lines.keys()].sort((a, b) => a - b)) {
      const hits = lines.get(n);
      if (hits > 0) hit++;
      out.push(`DA:${n},${hits}`);
    }
    out.push(`LF:${lines.size}`, `LH:${hit}`, "end_of_record");
  }
  fs.writeFileSync(output, out.join("\n") + "\n");
}

function moduleOf(rel) {
  const parts = rel.split("/");
  if (parts[0] === "src-tauri" && parts[1] === "src") return parts.length > 3 ? parts.slice(0, 3).join("/") : rel;
  if (parts[0] === "crates") return parts.slice(0, 2).join("/");
  return parts.length > 3 ? parts.slice(0, 3).join("/") : parts.slice(0, -1).join("/") || rel;
}

export function summarize(files, root) {
  const rows = [];
  for (const [file, lines] of files) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    let covered = 0;
    for (const hits of lines.values()) if (hits > 0) covered++;
    rows.push({ file: rel, module: moduleOf(rel), lines: lines.size, covered, uncovered: lines.size - covered });
  }
  const modules = new Map();
  for (const r of rows) {
    const m = modules.get(r.module) ?? { module: r.module, files: 0, lines: 0, covered: 0, uncovered: 0 };
    m.files++;
    m.lines += r.lines;
    m.covered += r.covered;
    m.uncovered += r.uncovered;
    modules.set(r.module, m);
  }
  const pct = (c, l) => (l ? Math.round((c / l) * 10000) / 100 : 100);
  const lines = rows.reduce((s, r) => s + r.lines, 0);
  const covered = rows.reduce((s, r) => s + r.covered, 0);
  const byUncovered = (a, b) => b.uncovered - a.uncovered || a.file?.localeCompare?.(b.file) || 0;
  return {
    total: { files: rows.length, lines, covered, uncovered: lines - covered, percent: pct(covered, lines) },
    modules: [...modules.values()].map((m) => ({ ...m, percent: pct(m.covered, m.lines) })).sort(byUncovered),
    files: rows.map((r) => ({ ...r, percent: pct(r.covered, r.lines) })).sort(byUncovered),
  };
}

export function writeSummary(summary, dir, label) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  const text = [
    `${label}: ${summary.total.percent}% lines (${summary.total.covered}/${summary.total.lines}, ${summary.total.uncovered} uncovered, ${summary.total.files} files)`,
    "",
    "module                                             lines  covered  uncovered      %",
    ...summary.modules.map((m) => `${m.module.padEnd(48)} ${String(m.lines).padStart(7)} ${String(m.covered).padStart(8)} ${String(m.uncovered).padStart(10)} ${m.percent.toFixed(2).padStart(6)}`),
  ].join("\n");
  fs.writeFileSync(path.join(dir, "summary.txt"), text + "\n");
  console.log(`\n${text.split("\n")[0]}\n  ${path.join(dir, "summary.txt")}`);
}
