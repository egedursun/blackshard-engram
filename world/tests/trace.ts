import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const STATUSES = ["OK", "MISSING", "WRONG", "UNTESTED", "PARTIAL"] as const;
export type Status = (typeof STATUSES)[number];

export const OWNERS = ["world-live", "world-ux", "world-audit-server", "world-audit-desktop", "world-anims", "world-gates", "blackshard", "manual"] as const;

export const MIN_REQUIREMENTS = 967;
export const MAX_OPEN = 210;
export const ACCEPTANCE = 40;

export type Requirement = {
  id: string;
  section: string;
  quote: string;
  text: string;
  impl: Cite[];
  rust: string[];
  vitest: string[];
  status: Status;
  note?: string;
  decision?: string;
};

export type Cite = { at: string; has: string };

export type Open = { id: string; owner: string; note: string };

export type Trace = {
  spec: string;
  version: string;
  base: string;
  requirements: Requirement[];
  open: Open[];
};

const ID = /^(R\d+(\.\d+)?-\d{2}|T\d{2}|A\d{2}|B[012]-\d{2,3})$/;

export function load(root: string): Trace {
  return JSON.parse(readFileSync(join(root, "docs", "spec-trace.json"), "utf8")) as Trace;
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const files = new Map<string, string | null>();

function read(root: string, path: string): string | null {
  if (!files.has(path)) files.set(path, existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null);
  return files.get(path) ?? null;
}

export function rustTestExists(source: string, name: string): boolean {
  const lines = source.split("\n");
  const head = new RegExp(`^\\s*(pub(\\(crate\\))?\\s+)?(async\\s+)?fn\\s+${escape(name)}\\s*[(<]`);
  for (let i = 0; i < lines.length; i++) {
    if (!head.test(lines[i])) continue;
    for (let j = i - 1; j >= 0 && j >= i - 6; j--) {
      const l = lines[j].trim();
      if (/^#\[(tokio::)?test\b/.test(l)) return true;
      if (!l.startsWith("#[") && !l.startsWith("//")) break;
    }
  }
  return false;
}

export function vitestTestExists(source: string, title: string): boolean {
  const call = new RegExp(`\\b(?:it|test)(?:\\.\\w+(?:\\((?:[^()]|\\([^()]*\\))*\\))?)*\\(\\s*(["'\`])${escape(title)}\\1`);
  return call.test(source);
}

function split(ref: string): [string, string] | null {
  const at = ref.indexOf("::");
  return at > 0 ? [ref.slice(0, at), ref.slice(at + 2)] : null;
}

export function problems(trace: Trace, root: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of trace.requirements) {
    if (!ID.test(r.id)) out.push(`${r.id}: bad id`);
    if (seen.has(r.id)) out.push(`${r.id}: duplicate id`);
    seen.add(r.id);
    if (!STATUSES.includes(r.status)) out.push(`${r.id}: unknown status ${r.status}`);
    if (!r.text?.trim() || !r.quote?.trim()) out.push(`${r.id}: needs a quote and a paraphrase`);
    if (r.status === "OK" && r.rust.length + r.vitest.length === 0) out.push(`${r.id}: OK without a covering test`);
    if (r.status === "OK" && r.impl.length === 0) out.push(`${r.id}: OK without an implementing location`);
    if (r.decision !== undefined && !r.decision.trim()) out.push(`${r.id}: an owner decision needs its text`);
    for (const { at, has } of r.impl) {
      const m = /^(.+):(\d+)$/.exec(at);
      const source = m ? read(root, m[1]) : null;
      const lines = source?.split("\n") ?? [];
      if (!m || source === null) out.push(`${r.id}: implementing file missing: ${at}`);
      else if (Number(m[2]) < 1 || Number(m[2]) > lines.length) out.push(`${r.id}: line out of range: ${at}`);
      else if (!has?.trim() || !lines[Number(m[2]) - 1].includes(has)) out.push(`${r.id}: ${at} no longer holds ${JSON.stringify(has ?? "")}`);
    }
    for (const ref of r.rust) {
      const parts = split(ref);
      const source = parts ? read(root, parts[0]) : null;
      if (!parts || source === null || !rustTestExists(source, parts[1])) out.push(`${r.id}: Rust test no longer exists: ${ref}`);
    }
    for (const ref of r.vitest) {
      const parts = split(ref);
      const source = parts ? read(root, parts[0]) : null;
      if (!parts || source === null || !vitestTestExists(source, parts[1])) out.push(`${r.id}: vitest test no longer exists: ${ref}`);
    }
  }
  const acceptance = trace.requirements.filter((r) => r.section === "20").map((r) => r.id);
  const expected = Array.from({ length: ACCEPTANCE }, (_, i) => `T${String(i + 1).padStart(2, "0")}`);
  if (acceptance.join() !== expected.join()) out.push(`section 20 must list T01..T${ACCEPTANCE} in order`);
  if (trace.requirements.length < MIN_REQUIREMENTS) out.push(`only ${trace.requirements.length} requirements, at least ${MIN_REQUIREMENTS} were traced`);
  const byId = new Map(trace.requirements.map((r) => [r.id, r]));
  const open = new Set<string>();
  for (const o of trace.open) {
    if (open.has(o.id)) out.push(`${o.id}: listed twice in open`);
    open.add(o.id);
    const r = byId.get(o.id);
    if (!r) out.push(`${o.id}: open entry for an unknown requirement`);
    else if (r.status === "OK") out.push(`${o.id}: is OK now, remove it from open`);
    if (!OWNERS.includes(o.owner as (typeof OWNERS)[number])) out.push(`${o.id}: unknown owner ${o.owner}`);
    if (!o.note?.trim()) out.push(`${o.id}: open entry needs an owner note`);
  }
  for (const r of trace.requirements) if (r.status !== "OK" && !open.has(r.id)) out.push(`${r.id}: is ${r.status} but not in the open list`);
  if (trace.open.length > MAX_OPEN) out.push(`the open list grew to ${trace.open.length}, the limit is ${MAX_OPEN}`);
  return out;
}

export function refit(trace: Trace, root: string): number {
  let moved = 0;
  for (const r of trace.requirements)
    r.impl = r.impl.map((c) => {
      const m = /^(.+):(\d+)$/.exec(c.at);
      const source = m ? read(root, m[1]) : null;
      if (!m || source === null || !c.has) return c;
      const lines = source.split("\n");
      const n = Number(m[2]);
      if (lines[n - 1]?.includes(c.has)) return c;
      const hits = lines.flatMap((l, i) => (l.includes(c.has) ? [i + 1] : []));
      if (!hits.length) return c;
      const best = hits.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
      moved++;
      return { at: `${m[1]}:${best}`, has: c.has };
    });
  return moved;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function refs(list: string[]): string {
  return list.map((x) => `\`${cell(x)}\``).join("<br>");
}

export function render(trace: Trace): string {
  const counts = new Map<string, number>(STATUSES.map((s) => [s, 0]));
  for (const r of trace.requirements) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  const owners = new Map<string, number>();
  for (const o of trace.open) owners.set(o.owner, (owners.get(o.owner) ?? 0) + 1);
  const open = new Map(trace.open.map((o) => [o.id, o]));
  const lines: string[] = [
    "# Engram World spec traceability",
    "",
    `Generated from \`docs/spec-trace.json\` by \`npm run trace\`. Do not edit by hand. Spec: ${trace.spec} ${trace.version}. Traced against ${trace.base}.`,
    "",
    "`tests/trace.test.ts` and `server/src/tests/trace.rs` fail when a requirement is not OK and is missing from the open list, when an open entry is stale, when a listed test no longer exists, when a cited line no longer holds its cited snippet, or when the open list grows past its limit. `npm run trace` moves a citation whose snippet only moved within its file to the nearest line that holds it; a snippet that is gone must be cited again by hand.",
    "",
    "## Counts",
    "",
    "| Status | Count |",
    "|---|---|",
    ...STATUSES.map((s) => `| ${s} | ${counts.get(s)} |`),
    `| Total | ${trace.requirements.length} |`,
    "",
    "| Open owner | Count |",
    "|---|---|",
    ...[...owners.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([o, n]) => `| ${o} | ${n} |`),
    "",
    "## Requirements",
    "",
  ];
  let section = "";
  for (const r of trace.requirements) {
    if (r.section !== section) {
      section = r.section;
      lines.push("", `### ${section === "20" ? "20. Acceptance tests" : section === "EkA" ? "Ek A" : section}`, "", "| Id | Requirement | Implementation | Tests | Status |", "|---|---|---|---|---|");
    }
    const o = open.get(r.id);
    const decided = r.decision ? ` Owner decision: ${cell(r.decision)}` : "";
    const status = (r.status === "OK" ? "OK" : `**${r.status}** (${o?.owner ?? "?"}): ${cell(o?.note ?? r.note ?? "")}`) + decided;
    lines.push(`| ${r.id} | ${cell(r.text)}<br>_${cell(r.quote)}_ | ${refs(r.impl.map((c) => c.at))} | ${refs([...r.rust, ...r.vitest])} | ${status} |`);
  }
  return lines.join("\n") + "\n";
}
