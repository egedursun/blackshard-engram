import { appendFileSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, expect } from "vitest";

// The hitch ratchet. The hitch detector (src/live/hitch.ts) gates every move, walk, stream and robot; the hitches that
// the shared fixes have not reached yet (a move's own choreography: a hand path keyed without ease, a table-tennis
// shuffle on planted feet, an arc a wall keeps tight) are listed in `tests/fixtures/hitches.json`, by test file and
// test name, as `hitch <kind> <part>` keys (with the stream and actor in the boundary gate). A test fails on any
// hitch that is not listed, so nothing new ever hitches, and on any listed hitch it no longer finds, so the list only
// ever shrinks: delete the entry when a fix removes it. After a fix, rewrite the entries of the tests you ran with
// `HITCH_KNOWN_WRITE=1` and `node scripts/hitches.mjs`; never edit the list by hand to let a new hitch in.
type Known = Record<string, Record<string, string[]>>;

const DIR = join(__dirname, "..", "fixtures");
const KNOWN: Known = JSON.parse(readFileSync(join(DIR, "hitches.json"), "utf8"));
const WRITE = !!process.env.HITCH_KNOWN_WRITE;

function where(): { file: string; name: string } {
  const s = expect.getState();
  return { file: relative(join(__dirname, ".."), s.testPath ?? "").replace(/\\/g, "/"), name: s.currentTestName ?? "" };
}

const found = new Map<string, Set<string>>();

// Whether the hitch `key` found by the running test is listed for it (it is then left out of the test's problems).
export function knownHitch(key: string): boolean {
  const { file, name } = where();
  const id = `${file}\u0000${name}`;
  if (!found.has(id)) found.set(id, new Set());
  found.get(id)!.add(key);
  return WRITE || (KNOWN[file]?.[name] ?? []).includes(key);
}

afterEach(() => {
  const { file, name } = where();
  const id = `${file}\u0000${name}`;
  const keys = [...(found.get(id) ?? [])].sort();
  found.delete(id);
  const listed = KNOWN[file]?.[name] ?? [];
  if (WRITE) {
    if (keys.length || listed.length) appendFileSync(join(DIR, "hitches.jsonl"), JSON.stringify({ file, name, keys }) + "\n");
    return;
  }
  const fixed = listed.filter((k) => !keys.includes(k));
  if (fixed.length) throw new Error(`fixed hitches still listed in tests/fixtures/hitches.json for "${name}", delete them: ${fixed.join(", ")}`);
});
