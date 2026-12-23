import * as THREE from "three";
import type { Box } from "../house";
import { AO, STRUCTURE } from "./theme";

export const AO_Y = 0.013;
export const CONTACT_Y = 0.0135;

function shadeMaterial(strength: number, pad: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: STRUCTURE.ao, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStrength = { value: strength };
    shader.uniforms.uPad = { value: pad };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aLocal;\nattribute vec3 aShape;\nvarying vec2 vLocal;\nvarying vec3 vShape;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocal = aLocal;\nvShape = aShape;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uStrength;\nuniform float uPad;\nvarying vec2 vLocal;\nvarying vec3 vShape;")
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\nvec2 q = abs(vLocal) - vShape.xy + vShape.z;\nfloat d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vShape.z;\ndiffuseColor.a *= uStrength * (1.0 - smoothstep(-uPad * 0.35, uPad, d));\nif (diffuseColor.a < 0.003) discard;",
      );
  };
  m.customProgramCacheKey = () => "shading.sdf";
  return m;
}

type Quad = { cx: number; cz: number; hx: number; hz: number; r: number; pad: number };

function quads(list: Quad[], y: number, material: THREE.MeshBasicMaterial, name: string): THREE.Mesh {
  const pos: number[] = [];
  const local: number[] = [];
  const shape: number[] = [];
  const idx: number[] = [];
  list.forEach((q, k) => {
    const ex = q.hx + q.pad;
    const ez = q.hz + q.pad;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(q.cx + sx * ex, y, q.cz + sz * ez);
      local.push(sx * ex, sz * ez);
      shape.push(q.hx, q.hz, q.r);
    }
    const b = k * 4;
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aLocal", new THREE.Float32BufferAttribute(local, 2));
  g.setAttribute("aShape", new THREE.Float32BufferAttribute(shape, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.renderOrder = 1;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

export function wallOcclusion(walls: Box[]): THREE.Mesh {
  const list = walls.map((b): Quad => ({ cx: (b[0] + b[2]) / 2, cz: (b[1] + b[3]) / 2, hx: (b[2] - b[0]) / 2, hz: (b[3] - b[1]) / 2, r: 0.01, pad: AO.wallWidth }));
  return quads(list, AO_Y, shadeMaterial(AO.wallStrength, AO.wallWidth), "rug.ao");
}

export function contactShadows(boxes: Box[]): THREE.Mesh {
  const list = boxes.map((b): Quad => {
    const hx = (b[2] - b[0]) / 2;
    const hz = (b[3] - b[1]) / 2;
    return { cx: (b[0] + b[2]) / 2, cz: (b[1] + b[3]) / 2, hx: Math.max(hx - AO.contactInset, 0.02), hz: Math.max(hz - AO.contactInset, 0.02), r: Math.min(hx, hz, 0.2), pad: AO.contactPad };
  });
  return quads(list, CONTACT_Y, shadeMaterial(AO.contactStrength, AO.contactPad), "rug.contact");
}
