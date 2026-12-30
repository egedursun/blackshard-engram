import * as THREE from "three";
import type { Kiosk } from "../../src/anim/kits/plaj/buffet-robot";
import { kioskPieces } from "../../src/station/plaj/buffet";
import { aabbOf, type Solid } from "../anim/harness";
import { obbFrom } from "../obb";
import { shrink } from "../models";

// The kiosk's equipment (station/plaj/buffet.ts) as solids, each named for what it is.
export function equipmentSolids(k: Kiosk): Solid[] {
  return kioskPieces(k).map((p) => {
    const [x0, y0, z0, x1, y1, z1] = p.box;
    const g = new THREE.BufferGeometry();
    g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    const obb = shrink(obbFrom(g, new THREE.Matrix4()));
    return { name: p.name, obb, aabb: aabbOf(obb) };
  });
}
