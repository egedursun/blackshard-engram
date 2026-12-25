import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import { BODIES, BUILDS, PROPORTIONS, SERVED, lookFor, proportionsFor, serveLooks, type BodyType, type Build } from "../src/character/outfit";
import { JOINTS, OFFSET, buildRig } from "../src/character/rig";
import wardrobe from "../src/protocol/wardrobe.json";

function box(body: BodyType, build: Build, name: string, side: 1 | -1 = 1): THREE.Box3 {
  const rig = buildRig(lookFor(body, undefined, build));
  rig.root.updateMatrixWorld(true);
  const found: THREE.Box3[] = [];
  rig.root.traverse((o) => {
    if (o.name === name && (o as THREE.Mesh).isMesh) found.push(new THREE.Box3().setFromObject(o));
  });
  return found.find((b) => Math.sign(b.getCenter(new THREE.Vector3()).x) === side) ?? found[0];
}

function size(b: THREE.Box3): THREE.Vector3 {
  return b.getSize(new THREE.Vector3());
}

afterEach(() => {
  serveLooks(null);
});

describe("the slim, medium and large bodies", () => {
  it("leaves the medium body exactly as it was", () => {
    for (const body of BODIES) expect(proportionsFor(body, "medium")).toMatchObject(PROPORTIONS[body]);
  });

  it("keeps every joint and the height, so every animation fits every build", () => {
    for (const body of BODIES) {
      const tall = (build: Build) => {
        const b = new THREE.Box3().setFromObject(buildRig(lookFor(body, undefined, build)).root);
        return [b.min.y, b.max.y];
      };
      for (const build of BUILDS) {
        const rig = buildRig(lookFor(body, undefined, build));
        for (const name of JOINTS) expect(rig.joints[name].position.toArray()).toEqual(OFFSET[name].map(Number));
        expect(tall(build)[0]).toBeCloseTo(tall("medium")[0], 6);
        expect(tall(build)[1]).toBeCloseTo(tall("medium")[1], 6);
      }
    }
  });

  it("sizes the torso and the limbs by the catalog's deltas", () => {
    for (const body of BODIES)
      for (const build of ["slim", "large"] as const) {
        const deltas = wardrobe.builds.find((b) => b.id === build)!.deltas;
        for (const [part, mesh] of [["chest", "body.chest"], ["waist", "body.waist"], ["hips", "body.hips"], ["upperArm", "body.upperArm"], ["forearm", "body.forearm"], ["thigh", "body.thigh"], ["shin", "body.shin"]] as const) {
          const d = deltas.find((x) => x.part === part)!;
          const now = size(box(body, build, mesh));
          const was = size(box(body, "medium", mesh));
          expect(now.x / was.x, `${body} ${build} ${part} width`).toBeCloseTo(d.width, 2);
          expect(now.z / was.z, `${body} ${build} ${part} depth`).toBeCloseTo(d.depth, 2);
        }
      }
  });

  it("grows the arms and legs away from the body and the waist toward the back", () => {
    for (const body of BODIES)
      for (const build of ["slim", "large"] as const) {
        for (const mesh of ["body.upperArm", "body.forearm", "body.thigh", "body.shin"])
          for (const side of [1, -1] as const) {
            const inner = (b: THREE.Box3) => (side > 0 ? b.min.x : -b.max.x);
            expect(inner(box(body, build, mesh, side)), `${body} ${build} ${mesh}`).toBeCloseTo(inner(box(body, "medium", mesh, side)), 6);
          }
        expect(box(body, build, "body.waist").max.z).toBeCloseTo(box(body, "medium", "body.waist").max.z, 6);
      }
  });

  it("draws the build the server sends", () => {
    for (const body of BODIES) expect(lookFor(body).build).toBeUndefined();
    const large = { ...SERVED.female, build: "large" };
    serveLooks({ male: large, female: large });
    expect(lookFor("female").build).toBe("large");
    expect(size(box("female", lookFor("female").build!, "body.chest")).x).toBeGreaterThan(size(box("female", "medium", "body.chest")).x);
  });
});
