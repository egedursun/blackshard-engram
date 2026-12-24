import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TABLE } from "../src/anim/kits/meeting/table";
import { OBSIDIAN, OBSIDIAN_STONE, OBSIDIAN_TOP } from "../src/items/command/lab";
import { DESK_HEIGHT } from "../src/items/furniture";
import { materialClass } from "../src/scene/instancer";
import { FLOORS, RUG_TONES, TONES, contrast } from "../src/scene/theme";
import { builtAll, worldBox } from "./models";

const tables = builtAll().filter((b) => b.p.kind === "obsidian_table");

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

const hex = (m: THREE.Mesh) => `#${(m.material as THREE.MeshStandardMaterial).color.getHexString()}`;

describe("obsidian meeting tables", () => {
  it("stands as all four meeting room copies", () => {
    expect(tables.map((t) => t.p.id).sort()).toEqual(["obsidian_table_1", "obsidian_table_2", "obsidian_table_3", "obsidian_table_4"]);
  });

  it("reads as a near-black top on the light meeting floor and its rug", () => {
    for (const t of tables) {
      const top = meshesOf(t.root).find((m) => m.name === "table.top")!;
      expect(hex(top)).toBe(TONES.obsidian.body);
      expect(contrast(hex(top), FLOORS.gorusme), t.p.id).toBeGreaterThanOrEqual(7);
      expect(contrast(hex(top), RUG_TONES.meeting.color), t.p.id).toBeGreaterThanOrEqual(5);
      for (const f of meshesOf(t.root).filter((m) => m.name === "table.facet")) expect(contrast(hex(f), FLOORS.gorusme), t.p.id).toBeGreaterThanOrEqual(7);
    }
  });

  it("outlines the silhouette with a lit edge and keeps every inlay flush with the top", () => {
    for (const t of tables) {
      const glows = meshesOf(t.root).filter((m) => m.name.startsWith("glow."));
      expect(glows.map((m) => m.name)).toContain("glow.edge");
      const edge = glows.find((m) => m.name === "glow.edge")!;
      expect(contrast(hex(edge), TONES.obsidian.body)).toBeGreaterThanOrEqual(7);
      const inv = t.root.matrixWorld.clone().invert();
      const v = new THREE.Vector3();
      const S = OBSIDIAN_STONE;
      for (const m of glows) {
        const pos = m.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
          if (v.y <= DESK_HEIGHT + 0.003) continue;
          expect(Math.hypot(v.x - S.x, v.z - S.z), `${t.p.id} ${m.name}`).toBeLessThanOrEqual(S.r * S.sx + 0.002);
          expect(v.y, `${t.p.id} ${m.name}`).toBeLessThanOrEqual(DESK_HEIGHT + S.h);
        }
      }
      const solid = meshesOf(t.root).filter((m) => !m.name.startsWith("glow.") && m.name !== "table.rim");
      for (const m of solid) expect(new THREE.Box3().setFromObject(m).max.y, `${t.p.id} ${m.name}`).toBeLessThanOrEqual(DESK_HEIGHT + 0.001);
    }
  });

  it("keeps the footprint inside its layout box and the slots where the kit lights them", () => {
    for (const t of tables) {
      const wb = worldBox(t.root);
      const [x0, z0, x1, z1] = t.p.box;
      expect(wb.min.x).toBeGreaterThanOrEqual(x0 - 1e-6);
      expect(wb.min.z).toBeGreaterThanOrEqual(z0 - 1e-6);
      expect(wb.max.x).toBeLessThanOrEqual(x1 + 1e-6);
      expect(wb.max.z).toBeLessThanOrEqual(z1 + 1e-6);
    }
    expect(TABLE.slotR).toBeCloseTo(OBSIDIAN.radius - 0.09, 6);
    expect(TABLE.slotR + 0.012).toBeLessThan((tables[0].p.w / 2 - 0.01 - OBSIDIAN_TOP.bevel) * Math.cos(Math.PI / 8));
  });

  it("draws the table in at most ten meshes and three static material classes, and each chair in at most ten", () => {
    for (const t of tables) {
      const table = meshesOf(t.root);
      expect(table.length).toBeLessThanOrEqual(10);
      expect(new Set(table.map((m) => materialClass(m.material as THREE.Material)?.uuid)).size).toBeLessThanOrEqual(3);
      for (const chair of t.extras) expect(meshesOf(chair).length).toBeLessThanOrEqual(10);
    }
  });
});
