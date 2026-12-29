// Folds the hitch ratchet's fresh findings (tests/fixtures/hitches.jsonl, written by the gates under
// HITCH_KNOWN_WRITE=1) into tests/fixtures/hitches.json: every case that ran replaces its entry (and drops it when it
// found nothing), cases that did not run keep theirs. Sorted; the .jsonl is removed. See tests/anim/hitches.ts.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "tests", "fixtures");
const lines = join(dir, "hitches.jsonl");
const out = JSON.parse(readFileSync(join(dir, "hitches.json"), "utf8"));
const fresh = {};
if (existsSync(lines))
  for (const l of readFileSync(lines, "utf8").split("\n").filter(Boolean)) {
    const { file, name, keys } = JSON.parse(l);
    const k = `${file}\u0000${name}`;
    fresh[k] = [...new Set([...(fresh[k] ?? []), ...keys])];
  }
for (const [k, keys] of Object.entries(fresh)) {
  const [file, name] = k.split("\u0000");
  out[file] ??= {};
  if (keys.length) out[file][name] = keys.sort();
  else delete out[file][name];
  if (!Object.keys(out[file]).length) delete out[file];
}
const sorted = Object.fromEntries(Object.keys(out).sort().map((g) => [g, Object.fromEntries(Object.keys(out[g]).sort().map((k) => [k, out[g][k]]))]));
writeFileSync(join(dir, "hitches.json"), JSON.stringify(sorted, null, 1) + "\n");
if (existsSync(lines)) rmSync(lines);
console.log(Object.entries(sorted).map(([f, v]) => `${f}: ${Object.keys(v).length} tests, ${Object.values(v).flat().length} hitches`).join("\n"));
