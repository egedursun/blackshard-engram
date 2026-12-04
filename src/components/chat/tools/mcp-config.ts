import { t } from "@/i18n";
import type { ToolServer, ToolServerInput } from "@/lib/api";

export interface Pair {
  id: number;
  key: string;
  value: string;
  stored: boolean;
}

export interface Draft {
  id: string | null;
  name: string;
  kind: "stdio" | "http";
  command: string;
  args: string;
  cwd: string;
  url: string;
  env: Pair[];
  headers: Pair[];
}

export type Parsed = { name: string; draft: Draft };

export const EMPTY_DRAFT: Draft = { id: null, name: "", kind: "stdio", command: "", args: "", cwd: "", url: "", env: [], headers: [] };

let pairSeq = 0;
export function newPair(key = "", value = "", stored = false): Pair {
  pairSeq += 1;
  return { id: pairSeq, key, value, stored };
}

export function splitCommand(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const c of line.trim()) {
    if (quote) {
      if (c === quote) quote = null;
      else current += c;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (/\s/.test(c)) {
      if (current) out.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  if (current) out.push(current);
  return out;
}

export function draftFrom(server: ToolServer): Draft {
  const tr = server.transport;
  return {
    id: server.id,
    name: server.name,
    kind: tr.type === "http" ? "http" : "stdio",
    command: tr.type === "stdio" ? tr.command : "",
    args: tr.type === "stdio" ? tr.args.join("\n") : "",
    cwd: tr.type === "stdio" ? (tr.cwd ?? "") : "",
    url: tr.type === "http" ? tr.url : "",
    env: server.envKeys.map((key) => newPair(key, "", true)),
    headers: server.headerKeys.map((key) => newPair(key, "", true)),
  };
}

export function toInput(d: Draft): ToolServerInput {
  const pairs = (list: Pair[]) => list.filter((p) => p.key.trim()).map((p) => ({ key: p.key.trim(), value: p.stored && p.value === "" ? null : p.value }));
  return {
    id: d.id,
    name: d.name.trim(),
    transport:
      d.kind === "stdio"
        ? { type: "stdio", command: d.command.trim(), args: d.args.split("\n").map((a) => a.trim()).filter(Boolean), cwd: d.cwd.trim() || null }
        : { type: "http", url: d.url.trim() },
    env: d.kind === "stdio" ? pairs(d.env) : [],
    headers: d.kind === "http" ? pairs(d.headers) : [],
  };
}

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_KEY = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function validUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function pairProblem(list: Pair[], pattern: RegExp, invalid: (key: string) => string): string | null {
  const seen = new Set<string>();
  for (const p of list) {
    const key = p.key.trim();
    if (!key) continue;
    if (!pattern.test(key)) return invalid(key);
    const folded = key.toLowerCase();
    if (seen.has(folded)) return t.chat.tools.duplicateKey(key);
    seen.add(folded);
  }
  return null;
}

export function draftProblem(d: Draft): string | null {
  const L = t.chat.tools;
  if (d.kind === "http") {
    if (d.url.trim() && !validUrl(d.url)) return L.urlInvalid;
    return pairProblem(d.headers, HEADER_KEY, L.headerKeyInvalid);
  }
  return pairProblem(d.env, ENV_KEY, L.envKeyInvalid);
}

export function draftComplete(d: Draft): boolean {
  return d.name.trim().length > 0 && (d.kind === "stdio" ? d.command.trim().length > 0 : d.url.trim().length > 0);
}

function jsonError(err: unknown, text: string): string {
  const L = t.chat.tools;
  if (!(err instanceof SyntaxError)) return err instanceof Error ? err.message : L.jsonInvalid;
  const position = /position (\d+)/.exec(err.message)?.[1];
  const lineCol = /line (\d+) column (\d+)/.exec(err.message);
  if (lineCol) return L.jsonInvalidAt(Number(lineCol[1]), Number(lineCol[2]));
  if (position === undefined) return L.jsonInvalid;
  const before = text.slice(0, Number(position)).split("\n");
  return L.jsonInvalidAt(before.length, before[before.length - 1].length + 1);
}

function isServer(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v) && ("command" in (v as object) || "url" in (v as object) || "serverUrl" in (v as object));
}

function record(v: unknown): Pair[] {
  if (!v || typeof v !== "object" || Array.isArray(v)) return [];
  return Object.entries(v as Record<string, unknown>).map(([key, val]) => newPair(key, typeof val === "string" ? val : val == null ? "" : JSON.stringify(val)));
}

function toParsed(name: string, s: Record<string, unknown>): Parsed {
  const url = typeof s.url === "string" ? s.url : typeof s.serverUrl === "string" ? s.serverUrl : "";
  const label = (name || (typeof s.name === "string" ? s.name : "") || t.chat.tools.newService).slice(0, 60);
  if (url) return { name: label, draft: { ...EMPTY_DRAFT, name: label, kind: "http", url, headers: record(s.headers) } };
  const command = typeof s.command === "string" ? s.command : "";
  const args = Array.isArray(s.args) ? s.args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))) : [];
  return { name: label, draft: { ...EMPTY_DRAFT, name: label, kind: "stdio", command, args: args.join("\n"), cwd: typeof s.cwd === "string" ? s.cwd : "", env: record(s.env) } };
}

export function parseConfig(text: string): { items: Parsed[]; skipped: string[] } {
  const L = t.chat.tools;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new Error(jsonError(err, text));
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(L.jsonNotObject);
  const root = value as Record<string, unknown>;
  const container = root.mcpServers ?? root.servers ?? root.mcp_servers;
  let entries: [string, unknown][];
  if (container && typeof container === "object" && !Array.isArray(container)) entries = Object.entries(container as Record<string, unknown>);
  else if (isServer(root)) entries = [[typeof root.name === "string" ? root.name : "", root]];
  else entries = Object.entries(root).filter(([, v]) => isServer(v));
  if (entries.length === 0) throw new Error(L.jsonNoServer);
  const items: Parsed[] = [];
  const skipped: string[] = [];
  for (const [name, raw] of entries) {
    if (!isServer(raw)) {
      skipped.push(name);
      continue;
    }
    const parsed = toParsed(name, raw);
    if (draftComplete(parsed.draft)) items.push(parsed);
    else skipped.push(parsed.name);
  }
  if (items.length === 0) throw new Error(skipped.length > 0 ? L.jsonSkipped(skipped.join(", ")) : L.jsonNoServer);
  return { items, skipped };
}
