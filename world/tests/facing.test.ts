import { describe, expect, it } from "vitest";
import { USE, USE_FACING } from "../src/items/use";
import { useRows, usedKinds } from "./facing";

const DEG = 180 / Math.PI;

describe("every item with a use side is faced from that side while in use", () => {
  it("every item kind the engram uses in the house declares its use side or that it has none", () => {
    expect(usedKinds().filter((k) => !(k in USE))).toEqual([]);
  });

  it("at every item copy in the house the engram faces the use side and the part it works at", () => {
    const { rows, missing } = useRows();
    expect(missing).toEqual([]);
    expect(rows.length).toBeGreaterThan(0);
    const bad = rows
      .filter((r) => r.turn > USE_FACING.turn || r.aim > USE_FACING.aim)
      .map((r) => `${r.item} ${r.move} at ${r.t.toFixed(2)}s: turned ${(r.turn * DEG).toFixed(0)}° from the use side, ${(r.aim * DEG).toFixed(0)}° from the part`);
    expect(bad).toEqual([]);
  });
});
