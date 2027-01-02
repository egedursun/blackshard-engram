import * as THREE from "three";
import { buildModel } from "../items/catalog";
import type { Placement } from "../items/spec";
import { CUES } from "../scene/theme";

// The rim round the item the crosshair rests on in first person (DUNYAYA-GIRIS.md "Baktığın eşya yakınsa parlar"): the
// item's own model, built once beside the scene's, drawn as an inverted hull, its back faces pushed out along their
// normals by a nearly constant width on screen and lit in the scene's cue colour. The item itself hides the hull's
// middle, so only a thin glowing line round its silhouette shows, and whatever stands in front of the item hides the
// rim there too. One item at a time, in the person's own lazy chunk: nothing of it costs the startup.

export const OUTLINE = {
  // The rim's width: view-space metres per metre of distance (about 2 px at the first-person field of view).
  width: 0.0042,
  // A rim never thinner than this near the eyes (metres).
  least: 0.0035,
  opacity: 0.9,
  // How many built models are kept for looking back at.
  keep: 12,
};

const VERTEX = `
uniform float uWidth;
uniform float uLeast;
void main() {
  vec4 local = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 mv = modelViewMatrix * local;
  vec3 vn = normalize(normalMatrix * n);
  mv.xyz += vn * max(uLeast, uWidth * -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  gl_FragColor = vec4(uColor, uOpacity);
}`;

export function rimMaterial(color: string = CUES.lit): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: OUTLINE.opacity }, uWidth: { value: OUTLINE.width }, uLeast: { value: OUTLINE.least } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

export class Outline {
  private readonly group = new THREE.Group();
  private readonly material = rimMaterial();
  private readonly models = new Map<string, THREE.Object3D | null>();
  private shown: string | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = "owner.outline";
    this.group.renderOrder = 3;
    scene.add(this.group);
  }

  /// The item's model as placed, built once (null when it has none to build).
  model(p: Placement): THREE.Object3D | null {
    if (this.models.has(p.id)) return this.models.get(p.id)!;
    let out: THREE.Object3D | null = null;
    try {
      const holder = new THREE.Group();
      holder.name = `outline.${p.id}`;
      holder.position.set(p.x, 0, p.z);
      holder.rotation.y = p.yaw;
      holder.add(buildModel(p));
      holder.updateMatrixWorld(true);
      out = holder;
    } catch {
      out = null;
    }
    if (this.models.size >= OUTLINE.keep) {
      const first = this.models.keys().next().value;
      if (first !== undefined && first !== this.shown) this.models.delete(first);
    }
    this.models.set(p.id, out);
    return out;
  }

  /// The rim round item `p`, or none.
  show(p: Placement | null): void {
    if ((p?.id ?? null) === this.shown) return;
    this.group.clear();
    this.shown = p?.id ?? null;
    if (!p) return;
    const m = this.model(p);
    if (!m) return;
    const rim = m.clone(true);
    rim.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.Material | THREE.Material[];
      const glassy = Array.isArray(src) ? false : src.transparent && src.opacity < 0.5;
      if (glassy || !mesh.geometry.getAttribute("normal")) {
        mesh.visible = false;
        return;
      }
      mesh.material = this.material;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 3;
    });
    this.group.add(rim);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.material.dispose();
    this.models.clear();
  }
}
