import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { move } from "../../src/anim/kits";
import { TABLE, roomSeat } from "../../src/anim/kits/meeting/table";
import type { Seats } from "../../src/anim/kits/types";
import { colorOf, loopAt, near, parts, snap, type Snap } from "./beat";

function room(id: string, lt: number, seats: Seats | null): Snap {
  const s = snap(id, loopAt(id, lt / move(id).loop));
  const live = s.live!;
  const state = s.af.items.find((x) => x.id === live.id)!;
  live.update({ ...state, seats });
  live.root.updateMatrixWorld(true);
  return s;
}

function opacity(o: THREE.Object3D): number {
  let best = 0;
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.Material | undefined;
    if ((c as THREE.Mesh).isMesh && m && c.visible) best = Math.max(best, m.transparent ? m.opacity : 1);
  });
  return best;
}

function figures(s: Snap, min = 0.05): THREE.Object3D[] {
  return parts(s, "fx.figure").filter((o) => o.name === "fx.figure" && o.visible && opacity(o) >= min);
}

function where(o: THREE.Object3D): THREE.Vector3 {
  return o.getWorldPosition(new THREE.Vector3());
}

function reach(o: THREE.Object3D): number {
  const box = new THREE.Box3();
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) box.expandByObject(c);
  });
  const size = box.getSize(new THREE.Vector3());
  return Math.min(size.x, size.z) / 2;
}

const count = (id: string, lt: number, seats: Seats | null, min = 0.5) => figures(room(id, lt, seats), min).length;
const lowest = (id: string, lt: number, seats: Seats | null) => Math.min(...figures(room(id, lt, seats), 0.05).map((f) => where(f).y));

const all = (n: number): Seats => ({ people: n, lit: Array.from({ length: n }, (_, i) => i) });
const settled = (id: string) => move(id).loop - 0.5;

describe("rooms at the obsidian round table", () => {
  it("engram_room_open raises one silhouette per person in a half circle, nine at most, and none of them touch", () => {
    const s = room("engram_room_open", settled("engram_room_open"), all(9));
    const shown = figures(s, 0.5);
    expect(shown).toHaveLength(9);
    const at = shown.map(where);
    const r = Math.max(...shown.map(reach));
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) expect(Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z), `${i} and ${j} touch`).toBeGreaterThan(2 * r);
    const seats = Array.from({ length: 9 }, (_, i) => roomSeat(i, 9));
    expect(seats.every(([, z]) => z <= 1e-9), "the half circle is on the far side of the table, facing the agent").toBe(true);
    expect(Math.max(...seats.map(([x, z]) => Math.hypot(x, z)))).toBeLessThan(0.7);
    const crowd = room("engram_room_open", settled("engram_room_open"), all(12));
    expect(figures(crowd, 0.5)).toHaveLength(TABLE.room.max);
  });

  it("an added person rises and a removed one fades: nine with one taken out leave eight", () => {
    expect(count("engram_room_open", 0.6, all(9))).toBeLessThan(count("engram_room_open", 2.0, all(9)));
    expect(lowest("engram_room_open", 0.6, all(9))).toBeLessThan(lowest("engram_room_open", 2.0, all(9)));
    const removal: Seats = { people: 9, lit: [0, 1, 2, 3, 5, 6, 7, 8] };
    expect(count("engram_room_open", 1.92, removal, 0.3)).toBe(9);
    expect(count("engram_room_open", settled("engram_room_open"), removal)).toBe(8);
  });

  it("engram_room_ask sends a wave from the table's centre and only the people asked glow", () => {
    const seats: Seats = { people: 5, lit: [1, 3] };
    const wave = room("engram_room_ask", 1.3, seats);
    expect(parts(wave, "fx.ripple").filter((o) => o.name === "fx.ripple" && o.visible).length).toBeGreaterThan(0);
    const ripple = parts(wave, "fx.ripple").find((o) => o.visible)!;
    const centre = parts(wave, "fx.obsidian")[0] ?? wave.live!.root;
    const c = centre.getWorldPosition(new THREE.Vector3());
    const r = ripple.getWorldPosition(new THREE.Vector3());
    expect(Math.hypot(r.x - c.x, r.z - c.z)).toBeLessThan(0.05);
    const s = room("engram_room_ask", 2.4, seats);
    const shown = figures(s, 0.05);
    expect(shown).toHaveLength(5);
    const full = Math.max(...shown.map(opacity));
    const glowing = shown.filter((f) => opacity(f) > 0.9 * full && near(colorOf(f), new THREE.Color(TABLE.cyan).getHex()));
    expect(glowing).toHaveLength(2);
    expect(shown.filter((f) => opacity(f) <= (TABLE.room.dim + 0.05) * full)).toHaveLength(3);
  });

  it("the two-chair table itself is unchanged and a room without known seats still shows a few people", () => {
    const none = room("engram_room_ask", 2.4, null);
    expect(none.live!.extras, "the table keeps its two chairs").toHaveLength(2);
    expect(move("engram_room_open").item).toBe("obsidian_table");
    expect(move("engram_room_ask").item).toBe("obsidian_table");
    expect(figures(none, 0.05).length).toBe(TABLE.room.guess);
  });

  it("a room the server reports with nobody in it still shows the fallback silhouettes for open and ask", () => {
    const empty: Seats = { people: 0, lit: [] };
    expect(figures(room("engram_room_open", settled("engram_room_open"), empty), 0.5)).toHaveLength(TABLE.room.guess);
    expect(figures(room("engram_room_ask", 2.4, empty), 0.05)).toHaveLength(TABLE.room.guess);
  });
});
