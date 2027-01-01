import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect } from "vitest";
import { posixRelative } from "../posix-path";

// The hitch ratchet. The hitch detector (src/live/hitch.ts) gates every move, walk, stream and robot; the hitches the
// shared fixes have not reached yet (a move's own choreography: a hand path keyed without ease, a cut exit squeezed
// into a second, a table-tennis shuffle on planted feet, an arc a wall keeps tight) are listed in
// `tests/fixtures/hitches.json` as groups, one per move or actor (a test of one move, or a stream's actor in the
// boundary gate): how many distinct hitches (`kind part`, per variant) it has, the cause and a one-line reason.
// A test fails when a group's count rises or a new group appears, so nothing new ever hitches, and when a count
// drops, so the file shrinks with every fix. After a fix, rewrite the groups of the tests you ran with
// `HITCH_KNOWN_WRITE=1` and `node scripts/hitches.mjs`; never edit a count by hand to let a hitch in.
export type Group = { file: string; test: string; count: number; cause: string; reason: string };

const DIR = join(__dirname, "..", "fixtures");
const GROUPS: Record<string, Group> = JSON.parse(readFileSync(join(DIR, "hitches.json"), "utf8")).groups ?? {};
const WRITE = !!process.env.HITCH_KNOWN_WRITE;

function where(): { file: string; test: string } {
  const s = expect.getState();
  return { file: posixRelative(join(__dirname, ".."), s.testPath ?? ""), test: s.currentTestName ?? "" };
}

const idOf = (file: string, test: string, group?: string) => (group === undefined ? `${file} › ${test}` : `${file} › ${test} › ${group}`);

// What the running test found, by group.
const found = new Map<string, { file: string; test: string; keys: Set<string> }>();

// Whether the hitch `key` (`kind part`, with its variant) of `group` (the move or actor; the test itself by default)
// is covered by a listed group, so it is left out of the test's problems. The counts are checked when the test ends.
export function knownHitch(key: string, group?: string): boolean {
  const { file, test } = where();
  const id = idOf(file, test, group);
  let g = found.get(id);
  if (!g) {
    g = { file, test, keys: new Set() };
    found.set(id, g);
  }
  g.keys.add(key);
  return WRITE || id in GROUPS;
}

afterEach(() => {
  const { file, test } = where();
  const mine = [...found.entries()].filter(([, g]) => g.file === file && g.test === test);
  for (const [id] of mine) found.delete(id);
  if (WRITE) {
    for (const [id, g] of mine) appendFileSync(join(DIR, "hitches.jsonl"), JSON.stringify({ id, file, test, keys: [...g.keys].sort() }) + "\n");
    // Listed groups of this test that found nothing are written empty, so the fold drops them.
    for (const [id, g] of Object.entries(GROUPS)) if (g.file === file && g.test === test && !mine.some(([m]) => m === id)) appendFileSync(join(DIR, "hitches.jsonl"), JSON.stringify({ id, file, test, keys: [] }) + "\n");
    return;
  }
  const wrong: string[] = [];
  for (const [id, g] of mine) {
    const listed = GROUPS[id];
    if (!listed) wrong.push(`new hitch group ${id}: ${[...g.keys].sort().join(", ")}`);
    else if (g.keys.size > listed.count) wrong.push(`${id} has ${g.keys.size} hitches, listed ${listed.count}: ${[...g.keys].sort().join(", ")}`);
    else if (g.keys.size < listed.count) wrong.push(`${id} is down to ${g.keys.size} hitches from ${listed.count}: shrink tests/fixtures/hitches.json`);
  }
  for (const [id, g] of Object.entries(GROUPS)) if (g.file === file && g.test === test && !mine.some(([m]) => m === id)) wrong.push(`${id} no longer hitches: delete it from tests/fixtures/hitches.json`);
  if (wrong.length) throw new Error(wrong.join("\n"));
});
