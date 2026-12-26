import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KITS } from "../../src/anim/kits";
import type { Table } from "../../src/anim/bake";
import { CLIP } from "./clip";
import { bakeMoves } from "./bake";
import { staged } from "./view";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const file = join(root, "src", "anim", "kits", "fit-bake.json");
const baking = process.env.npm_lifecycle_event === "bake" || !!process.env.BAKE_PART;
const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

function save(t: Table, to: string): void {
  const moves = Object.fromEntries(Object.entries(t.moves).sort(([a], [b]) => a.localeCompare(b)));
  const lines = Object.entries(moves).map(([id, m]) => `    ${JSON.stringify(id)}: ${JSON.stringify(m)}`);
  writeFileSync(to, `{\n  "scale": ${t.scale},\n  "moves": {\n${lines.join(",\n")}\n  }\n}\n`);
}

describe("the baked fit curves", () => {
  it.runIf(baking)("bake every move on every build", () => {
    const now = JSON.parse(readFileSync(file, "utf8")) as Table;
    const log = process.env.BAKE_LOG;
    const { table } = bakeMoves(pick, (s) => (log ? appendFileSync(log, `${s}\n`) : console.log(s)));
    for (const id of Object.keys(now.moves)) if (!pick || pick.has(id)) delete now.moves[id];
    Object.assign(now.moves, table);
    const part = process.env.BAKE_PART;
    save(part ? { scale: now.scale, moves: table } : now, part ?? file);
  }, 24 * 3600 * 1000);

  it("medium carries no body correction and every curve fits its move's loop", () => {
    const t = JSON.parse(readFileSync(file, "utf8")) as Table;
    const moves = new Map(KITS.flatMap((k) => k.moves).map((m) => [m.id, m]));
    const out: string[] = [];
    for (const [id, m] of Object.entries(t.moves)) {
      const def = moves.get(id);
      if (!def) {
        out.push(`${id}: no such move`);
        continue;
      }
      if (m.n !== Math.max(1, Math.round(def.loop / CLIP.step))) out.push(`${id}: ${m.n} samples`);
      for (const [key, ch] of Object.entries(m.at))
        for (const [name, v] of Object.entries(ch)) {
          if (key.endsWith(":medium") && !name.includes(":")) out.push(`${id} ${key}: ${name} on medium`);
          if (name === "head" && staged(def)) out.push(`${id} ${key}: head turned away from the live camera`);
          const dim = name === "L" || name === "R" ? 4 : name === "head" ? 2 : 1;
          if (v.length !== m.n * dim) out.push(`${id} ${key} ${name}: ${v.length} values`);
        }
    }
    expect(out).toEqual([]);
  });
});
