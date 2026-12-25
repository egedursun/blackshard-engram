import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BEARD_STYLES, BODIES, OUTFITS, SERVED, lookFor, outfitOf, type BeardStyle, type BodyType } from "../src/character/outfit";
import { FLUSH, buildRig, type Rig } from "../src/character/rig";
import wardrobe from "../src/protocol/wardrobe.json";

const FACE = { from: 0.5, cone: (25 * Math.PI) / 180 };

function bearded(body: BodyType, style: BeardStyle, colour = "grey"): Rig {
  const look = { ...SERVED[body], beard: { style, colour, tone: null } };
  const rig = buildRig(lookFor(body, outfitOf(look, body)));
  rig.root.updateMatrixWorld(true);
  return rig;
}

function seen(rig: Rig, name: string): string[] {
  const head = rig.joints.head;
  const ray = new THREE.Raycaster();
  const problems: string[] = [];
  const targets: THREE.Object3D[] = [];
  head.traverse((o) => {
    if (o.name === name) targets.push(o);
  });
  for (const t of targets) {
    const at = new THREE.Vector3().setFromMatrixPosition(t.matrixWorld);
    for (const a of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
      const tilt = a === 0 ? 0 : FACE.cone;
      const phi = (a * Math.PI) / 4;
      const dir = new THREE.Vector3(Math.sin(tilt) * Math.cos(phi), Math.sin(tilt) * Math.sin(phi), Math.cos(tilt)).transformDirection(head.matrixWorld);
      ray.set(at.clone().addScaledVector(dir, FACE.from), dir.clone().negate());
      const hit = ray.intersectObject(head, true)[0];
      if (hit && hit.object.name !== name && /^body\.(beard|stubble)/.test(hit.object.name)) {
        problems.push(`${name} hidden by ${hit.object.name} from ${a}`);
        break;
      }
    }
  }
  return problems;
}

describe("every beard and moustache on every head", () => {
  for (const body of BODIES)
    for (const style of BEARD_STYLES)
      it(`${style} on the ${body} head leaves the mouth and the eyes open to the camera`, () => {
        const rig = bearded(body, style);
        const names: string[] = [];
        rig.joints.head.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && /^body\.(beard|stubble)/.test(o.name)) names.push(o.name);
        });
        expect(names.length).toBeGreaterThan(0);
        expect([...seen(rig, "body.mouth"), ...seen(rig, "body.eye"), ...seen(rig, "body.eye.white")]).toEqual([]);
      });

  it("takes the beard colour from the catalog and shares the hair's material when they match", () => {
    for (const body of BODIES) {
      const grey = wardrobe.hair_colours.find((c) => c.id === "grey")!.tone;
      const rig = bearded(body, "short_beard");
      const beard = rig.root.getObjectByName("body.beard") as THREE.Mesh;
      expect((beard.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(grey.slice(1));
      const look = { ...SERVED[body], hair: { ...SERVED[body].hair, colour: "grey", tone: null }, beard: { style: "goatee", colour: "grey", tone: null } };
      const same = buildRig(lookFor(body, outfitOf(look, body)));
      expect(same.root.getObjectByName("body.beard")!).toHaveProperty("material", (same.root.getObjectByName("body.hair") as THREE.Mesh).material);
      expect(same.materials.length).toBe(buildRig(lookFor(body)).materials.length);
    }
  });

  it("draws stubble flush, without a shadow, between the skin and the beard colour", () => {
    const rig = bearded("male", "stubble", "black");
    const stubble = rig.root.getObjectByName("body.stubble") as THREE.Mesh;
    expect(FLUSH.test(stubble.name)).toBe(true);
    expect(stubble.castShadow).toBe(false);
    const c = (stubble.material as THREE.MeshStandardMaterial).color;
    const skin = new THREE.Color(OUTFITS.male.skin.color);
    const black = new THREE.Color(wardrobe.hair_colours.find((h) => h.id === "black")!.tone);
    expect(c.r).toBeLessThan(skin.r);
    expect(c.r).toBeGreaterThan(black.r);
  });

  it("tucks the long beard against the chest when the head bows and lets it hang when it rises", () => {
    for (const body of BODIES) {
      const rig = bearded(body, "long_beard");
      const hang = rig.root.getObjectByName("body.beard.hang")!;
      rig.setHang!(0, 0);
      expect(hang.scale.y).toBe(1);
      rig.setHang!(0.6, 0.4);
      expect(hang.scale.y).toBeLessThan(1);
      expect(hang.rotation.x).toBeLessThan(0);
      rig.setHang!(-0.3, -0.3);
      expect(hang.scale.y).toBe(1);
    }
  });

  it("leaves today's two looks without a beard", () => {
    for (const body of BODIES) expect(lookFor(body).outfit.beard).toBeUndefined();
  });
});
