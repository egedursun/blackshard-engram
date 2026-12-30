// Folds the hitch ratchet's fresh findings (tests/fixtures/hitches.jsonl, written by the gates under
// HITCH_KNOWN_WRITE=1) into tests/fixtures/hitches.json: every group the tests that ran found replaces its entry with
// its count, cause and reason, and a group that found nothing is dropped; groups of tests that did not run keep
// theirs. Sorted; the .jsonl is removed. See tests/anim/hitches.ts.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "tests", "fixtures");
const lines = join(dir, "hitches.jsonl");
const groups = JSON.parse(readFileSync(join(dir, "hitches.json"), "utf8")).groups ?? {};

// The cause of a group: the kind most of its hitches are.
const CAUSES = {
  pop: "pose pop: the move's own keyed reach, grip or gaze",
  spin: "sharp turn: the move turns the body at once",
  corner: "sharp turn: a path corner kept tight (short legs or a wall)",
  start: "speed step: a walk or exit starts at full speed",
  stop: "speed step: a cut exit squeezed into its second stops dead",
  speed: "speed step: a cut exit squeezed into its second",
  slide: "foot slide: planted feet shuffle with the root",
  freeze: "hand-over: a play and a walk hand over on a frozen frame",
  blend: "hand-over: a play and a walk hand over with no blend",
};

function describe(keys) {
  const by = new Map();
  for (const k of keys) {
    const m = k.match(/hitch (\S+) (\S+)/);
    if (!m) continue;
    const parts = by.get(m[1]) ?? new Set();
    parts.add(m[2]);
    by.set(m[1], parts);
  }
  const kinds = [...by.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  const top = kinds[0]?.[0] ?? "pop";
  const reason = kinds.map(([k, p]) => `${k} (${[...p].sort().slice(0, 4).join(", ")}${p.size > 4 ? ", …" : ""})`).join("; ");
  return { cause: CAUSES[top] ?? top, reason };
}

const fresh = new Map();
if (existsSync(lines))
  for (const l of readFileSync(lines, "utf8").split("\n").filter(Boolean)) {
    const { id, file, test, keys } = JSON.parse(l);
    const g = fresh.get(id) ?? { file, test, keys: new Set() };
    for (const k of keys) g.keys.add(k);
    fresh.set(id, g);
  }
for (const [id, g] of fresh) {
  if (!g.keys.size) delete groups[id];
  else groups[id] = { file: g.file, test: g.test, count: g.keys.size, ...describe([...g.keys]) };
}
const sorted = Object.fromEntries(Object.keys(groups).sort().map((k) => [k, groups[k]]));
writeFileSync(join(dir, "hitches.json"), JSON.stringify({ groups: sorted }, null, 1) + "\n");
if (existsSync(lines)) rmSync(lines);
const all = Object.values(sorted);
console.log(`${all.length} groups, ${all.reduce((n, g) => n + g.count, 0)} hitches`);
