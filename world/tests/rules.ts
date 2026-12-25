import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILE = readFileSync(join(__dirname, "../server/src/rules.rs"), "utf8");
const TEXT = FILE.slice(FILE.indexOf("pub const RULES: Rules = Rules {"));

function term(t: string): number {
  return /^[\d_]+$/.test(t) ? Number(t.replace(/_/g, "")) : rule(t);
}

export function rule(name: string): number {
  const [first, ...rest] = TEXT.match(new RegExp(`\\b${name}(?:: u64 = |: )([^,;\\n]+)[,;]`))![1].trim().split(/ ([*/]) /);
  let v = term(first);
  for (let i = 0; i < rest.length; i += 2) v = rest[i] === "*" ? v * term(rest[i + 1]) : Math.floor(v / term(rest[i + 1]));
  return v;
}
