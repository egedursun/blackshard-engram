import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CUT_WALL_HEIGHT, FULL_WALL_HEIGHT, WALL_T, doorInfos, uniqueWalls, wallPieces } from "../scene/building";
import { WINDOW_HEAD, WINDOW_SILL } from "../layout";
import { STRUCTURE } from "../scene/theme";
import type { Box } from "../house";

// The house's cut walls at full height, shown only in first person (DUNYAYA-GIRIS.md "Duvarlar soluklaşmaz, katı
// durur"): from above the inner walls stand cut low so the rooms read as a plan, but at eye height a low wall is no
// wall. Each cut wall piece rises from its cut top to the full wall height (a window span on an outer cut wall
// rises as glass between a sill and a head), and each doorway in a cut wall gets its lintel. The pieces cast no
// shadow, so the rooms are lit as they are from above.
export const FP_WALLS = { lintel: 2.2 };

function slab(b: Box, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]);
  g.translate((b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  return g.index ? g.toNonIndexed() : g;
}

export function fpWalls(): THREE.Group {
  const group = new THREE.Group();
  group.name = "fp.walls";
  const solid: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const top = CUT_WALL_HEIGHT;
  for (const p of wallPieces()) {
    if (p.kind !== "wall" || p.height !== "cut" || p.y1 < top - 1e-3) continue;
    if (p.glass) {
      solid.push(slab(p.box, top, WINDOW_SILL));
      glass.push(slab(p.box, WINDOW_SILL, WINDOW_HEAD));
      solid.push(slab(p.box, WINDOW_HEAD, FULL_WALL_HEIGHT));
    } else solid.push(slab(p.box, top, FULL_WALL_HEIGHT));
  }
  const cut = uniqueWalls().filter((w) => w.height === "cut");
  for (const d of doorInfos()) {
    const t = WALL_T / 2;
    const b: Box = d.horizontal ? [d.a, d.line - t, d.b, d.line + t] : [d.line - t, d.a, d.line + t, d.b];
    const near = (w: Box) => w[0] <= b[2] + 0.05 && w[2] >= b[0] - 0.05 && w[1] <= b[3] + 0.05 && w[3] >= b[1] - 0.05;
    if (cut.some((w) => near(w.box))) solid.push(slab(b, FP_WALLS.lintel, FULL_WALL_HEIGHT));
  }
  const add = (list: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    const parts = list.filter((g) => g.getAttribute("position").count > 0);
    if (!parts.length) return;
    const merged = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  add(solid, new THREE.MeshStandardMaterial({ color: STRUCTURE.wall, roughness: 0.82 }), "fp.walls.solid");
  add(glass, new THREE.MeshPhysicalMaterial({ color: STRUCTURE.glassFrame, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false }), "fp.walls.glass");
  group.visible = false;
  return group;
}
