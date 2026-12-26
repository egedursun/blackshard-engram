import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { stanceFor } from "../src/panel/games/pool/pose";
import { TABLE } from "../src/panel/games/pool/rules";
import shots from "./fixtures/pool-shots.json";

describe("how often the engram reaches for the bridge stick", () => {
  it("leans over the table, deep or on the rail, for at least seven shots in ten over fifty simulated racks", () => {
    const list = (shots as [number, number, number][]).filter((_, i) => i % 2 === 0);
    expect(list.length).toBeGreaterThan(300);
    let rest = 0;
    for (const [x, y, deg] of list) {
      const a = (deg * Math.PI) / 180;
      const st = stanceFor(new THREE.Vector3(x - TABLE.w / 2, TABLE.ball, y - TABLE.h / 2), new THREE.Vector2(Math.cos(a), Math.sin(a)));
      if (st.mode === "rest") rest++;
    }
    const share = rest / list.length;
    expect(share).toBeLessThanOrEqual(0.3);
  });
});
