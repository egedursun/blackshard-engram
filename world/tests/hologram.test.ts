import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HOLO } from "../src/anim/kits/library/hologram";
import { HOLOGRAM, PEDESTAL_HEIGHT } from "../src/items/library";
import { BRAND, FLOORS, STRUCTURE, TONES, contrast, luminance, mixHex } from "../src/scene/theme";
import { builtAll } from "./models";

const H = TONES.holo;
const LIGHT = { ...FLOORS, wall: STRUCTURE.wall };
const DARK = { background: BRAND.background, hull: STRUCTURE.hull, cut: STRUCTURE.cut };

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

const std = (m: THREE.Mesh) => m.material as THREE.MeshStandardMaterial;

describe("hologram contrast", () => {
  it("the projection column darkens every floor and the wall panels behind it", () => {
    for (const [id, bg] of Object.entries(LIGHT)) expect(contrast(mixHex(bg, H.backdrop, HOLOGRAM.column.opacity), bg), id).toBeGreaterThanOrEqual(3.5);
  });

  it("the lit bust reads at least 3:1 against the column over every floor and the wall", () => {
    for (const [id, bg] of Object.entries(LIGHT)) {
      const behind = mixHex(bg, H.backdrop, HOLOGRAM.column.opacity);
      expect(contrast(H.slice, behind), id).toBeGreaterThanOrEqual(3);
      expect(luminance(H.slice), id).toBeGreaterThan(luminance(behind));
    }
  });

  it("the lit bust and its accents read against the dark station walls", () => {
    for (const [id, bg] of Object.entries(DARK)) expect(contrast(H.slice, bg), id).toBeGreaterThanOrEqual(4.5);
    expect(contrast(H.accent, H.backdrop)).toBeGreaterThanOrEqual(4);
    expect(contrast(H.pick, H.backdrop)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("hologram plinth model", () => {
  const plinths = builtAll().filter((b) => b.p.kind === "hologram");
  const first = plinths[0].root;
  const named = (name: string) => meshes(first).filter((m) => m.name === name);

  it("keeps the parts and pivots the hologram kit drives", () => {
    expect(plinths.length).toBeGreaterThan(0);
    for (const name of ["holo.pad", "holo.pedestal", "glow.palm", "glow.finger"]) expect(named(name).length, name).toBeGreaterThan(0);
    const pivots: Record<string, number> = { "fx.torso": 1.06, "fx.shoulders": 1.2, "fx.neck": 1.27, "fx.head": 1.4 };
    for (const [name, y] of Object.entries(pivots)) {
      const [m] = named(name);
      expect(m, name).toBeTruthy();
      expect(m.children.length, name).toBe(0);
      expect(m.position.toArray(), name).toEqual([0, y, 0]);
    }
    let faces: THREE.Object3D | undefined;
    first.traverse((o) => {
      if (!faces && o.name === "fx.faces") faces = o;
    });
    expect(faces!.position.y).toBeCloseTo(HOLO.facesY, 5);
    for (const m of meshes(faces!)) expect(m.userData.spin, m.name).toBe(HOLO.idleSpin);
  });

  it("builds a crisp, opaque bust above a clear emitter beam", () => {
    for (const name of ["fx.torso", "fx.shoulders", "fx.neck", "fx.head"]) {
      const m = std(named(name)[0]);
      expect(m.transparent, name).toBe(false);
      expect(m.emissiveIntensity, name).toBeGreaterThan(0);
    }
    const column = std(named("fx.column")[0]);
    expect(column.side).toBe(THREE.BackSide);
    expect(column.opacity).toBe(HOLOGRAM.column.opacity);
    const beam = named("fx.beam")[0];
    const box = new THREE.Box3().setFromObject(beam);
    expect(box.min.y).toBeCloseTo(PEDESTAL_HEIGHT - first.position.y + 0.022, 2);
    expect(box.max.y).toBeCloseTo(HOLOGRAM.column.from, 2);
  });
});

describe("translucent glow", () => {
  it("no glowing translucent part is washed below 30% opacity", () => {
    const thin = new Set<string>();
    for (const b of builtAll())
      for (const root of [b.root, ...b.extras])
        for (const m of meshes(root)) {
          const mt = std(m);
          if (!mt.isMeshStandardMaterial || !mt.transparent || mt.emissiveIntensity <= 0) continue;
          if (mt.opacity < 0.3) thin.add(`${b.p.kind}/${m.name} ${mt.opacity}`);
        }
    expect([...thin]).toEqual([]);
  });
});
