import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fxMat } from "./glow";

export const PERSON_HEIGHT = 1.02;

function slices(x: number, y0: number, y1: number, w0: number, w1: number, d: number, rz = 0): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const n = Math.max(1, Math.round((y1 - y0) / 0.032));
  for (let i = 0; i < n; i++) {
    const k = n === 1 ? 0 : i / (n - 1);
    const y = y0 + ((y1 - y0) * (i + 0.5)) / n;
    const g = new THREE.BoxGeometry(w0 + (w1 - w0) * k, 0.022, d);
    g.rotateZ(rz);
    g.translate(x - Math.sin(rz) * (y - (y0 + y1) / 2), y, 0);
    out.push(g);
  }
  return out;
}

export function personFigure(size: number, name = "fx.person"): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const body = mergeGeometries([
    ...slices(0, 0.9, 1.02, 0.12, 0.12, 0.13),
    ...slices(0, 0.86, 0.9, 0.06, 0.06, 0.06),
    ...slices(0, 0.53, 0.8, 0.2, 0.24, 0.12),
    ...slices(0, 0.4, 0.53, 0.17, 0.19, 0.11),
    ...[-1, 1].flatMap((sx) => [...slices(sx * 0.05, 0.02, 0.4, 0.07, 0.075, 0.08), ...slices(sx * 0.155, 0.48, 0.79, 0.055, 0.06, 0.07, sx * 0.1)]),
  ])!;
  const shoulders = mergeGeometries([...slices(0, 0.8, 0.87, 0.34, 0.3, 0.14)])!;
  for (const geo of [body, shoulders]) geo.scale(size, size, size);
  for (const [geo, color] of [[body, "#22d3ee"], [shoulders, "#8b6cff"]] as const) {
    const o = new THREE.Mesh(geo, fxMat(color, 0.9, 0.95));
    o.name = `${name}.part`;
    g.add(o);
  }
  return g;
}
