import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BODIES, BUILDS, OUTFITS, SERVED, lookFor, outfitOf, type BodyType, type Build } from "../src/character/outfit";
import { JOINTS, buildRig } from "../src/character/rig";
import { TOPS } from "../src/character/wear-rules";
import type { Look, Worn } from "../src/protocol";

const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function rigOf(body: BodyType, look: Partial<Look>, build: Build = "medium") {
  return buildRig(lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), build));
}

function named(root: THREE.Object3D, name: string, joint?: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name && (!joint || o.parent?.name === joint)) out.push(o as THREE.Mesh);
  });
  return out;
}

const hex = (m: THREE.Mesh) => `#${(m.material as THREE.MeshStandardMaterial).color.getHexString()}`;

const size = (m: THREE.Mesh) => {
  m.geometry.computeBoundingBox();
  return m.geometry.boundingBox!.getSize(new THREE.Vector3());
};

describe("tops", () => {
  it("leaves today's two looks undressed, so they draw exactly as before", () => {
    for (const body of BODIES) expect(OUTFITS[body].dress).toBeUndefined();
    expect(outfitOf({ ...SERVED.male, outer: worn("jacket", "red") }, "male").dress).toBeUndefined();
    expect(outfitOf({ ...SERVED.female, top: worn("shirt", "white") }, "female").dress?.top?.piece).toBe("shirt");
    expect(outfitOf({ ...SERVED.female, top: worn("tshirt", "red") }, "female").dress).toBeUndefined();
    expect(outfitOf({ ...SERVED.male, top: worn("tshirt", "red") }, "male").dress?.top?.piece).toBe("tshirt");
  });

  it("cuts every sleeve to the top: bare arms for the tank top, short sleeves for the T-shirt, long ones for the rest", () => {
    for (const body of BODIES) {
      const skin = OUTFITS[body].skin.color;
      for (const [piece, cut] of Object.entries(TOPS)) {
        const r = rigOf(body, { top: worn(piece, "red"), outer: null });
        const fore = named(r.root, "body.forearm", "forearm.L")[0];
        const arm = named(r.root, "body.upperArm", "upperArm.L");
        expect(hex(fore), `${body} ${piece}`).toBe(cut.sleeve === "long" ? "#c23b3b" : skin);
        expect(arm.length, `${body} ${piece}`).toBe(cut.sleeve === "short" ? 3 : 1);
        expect(named(r.root, "body.chest.panel").length).toBe(0);
      }
    }
  });

  it("gives each top its own details", () => {
    const r = (piece: string, outer: Worn | null = null) => rigOf("male", { top: worn(piece, "green"), outer });
    expect(named(r("hoodie").root, "body.hood").length).toBe(7);
    expect(named(r("sweater").root, "body.top.inner").length).toBeGreaterThan(8);
    expect(named(r("hoodie").root, "body.top.string").length).toBe(4);
    expect(named(r("hoodie").root, "body.top.pocket").length).toBe(2);
    expect(named(r("shirt").root, "body.collar.point").length).toBe(2);
    expect(named(r("shirt").root, "body.top.button").length).toBeGreaterThan(4);
    expect(named(r("tank_top").root, "body.top.strap").length).toBe(2);
    const sweater = named(r("sweater").root, "body.collar")[0];
    const crew = named(r("tshirt").root, "body.collar")[0];
    expect(size(sweater).y).toBeGreaterThan(size(crew).y);
  });

  it("opens the jacket over a top with lapels, buttons and the top's own cuff, and shows the top's collar, buttons and hood above it", () => {
    const jacket = worn("jacket", "grey");
    for (const [piece, cut] of Object.entries(TOPS)) {
      const r = rigOf("male", { top: worn(piece, "white"), outer: jacket });
      expect(hex(named(r.root, "body.forearm", "forearm.L")[0])).toBe("#8a8f98");
      const cuff = hex(named(r.root, "body.cuff", "forearm.L")[0]);
      expect(cuff, piece).not.toBe("#ff8a5c");
      if (cut.sleeve === "long" && cut.cuff !== "rib") expect(cuff, piece).toBe("#f2f2ef");
      expect(named(r.root, "body.top.inner", "chest").length).toBeGreaterThan(0);
      expect(named(r.root, "body.collar.lapel").length).toBe(2);
      expect(named(r.root, "body.top.button", "spine").length).toBeGreaterThanOrEqual(2);
    }
    expect(named(rigOf("male", { top: worn("shirt", "white"), outer: jacket }).root, "body.collar.point").length).toBe(2);
    expect(named(rigOf("male", { top: worn("hoodie", "grey"), outer: jacket }).root, "body.hood").length).toBe(7);
  });

  it("fits every top to every build through the body's own blocks", () => {
    for (const body of BODIES)
      for (const build of BUILDS) {
        const plain = buildRig(lookFor(body, undefined, build));
        const tee = rigOf(body, { top: worn("tshirt", "red"), outer: null }, build);
        const arm = size(named(plain.root, "body.upperArm", "upperArm.R")[0]);
        const sleeve = size(named(tee.root, "body.upperArm", "upperArm.R")[0]);
        expect(sleeve.x, `${body} ${build}`).toBeCloseTo(arm.x, 6);
        expect(sleeve.y).toBeLessThan(arm.y);
      }
  });

  it("puts every piece straight on a joint, so the merged body takes it in its draw calls", () => {
    for (const piece of Object.keys(TOPS)) {
      const r = rigOf("male", { top: worn(piece, "purple"), outer: null });
      r.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && /^body\.(top|hood|collar|cuff)/.test(o.name)) expect(JOINTS as readonly string[]).toContain(o.parent?.name);
      });
      const merged = buildRig(lookFor("male", outfitOf({ ...SERVED.male, top: worn(piece, "purple"), outer: null }, "male")), { merged: true });
      const skins = merged.root.children.filter((o) => (o as THREE.SkinnedMesh).isSkinnedMesh);
      expect(skins.length).toBeLessThan(24);
    }
  });
});
