import * as THREE from "three";
import { GHOST_OPACITY } from "../scene/instancer";
import { ISO, SCREEN_RIGHT, SCREEN_UP } from "../scene/camera";

// Seeing the engram through the station. Indoors, the house's walls are cut low and the items in front of the engram
// fade as ghosts (occlusion.ts). The station's venues have full-height walls, pavilions and an airlock built as merged
// meshes, so they cannot be ghosted one owner at a time. Instead every station surface carries this cut: while the
// engram is on the station floor, whatever lies between the camera and the engram, inside a square window around the
// engram's screen silhouette, is drawn as a screen-door at the ghosts' opacity. It is opaque rendering with a discard,
// so it adds no draw call, no sorting and no new mesh. Any mesh added under the station's group (a venue recipe's walls,
// a pavilion, the airlock, a tree) gets it when the station wires its group, so a new venue needs nothing of its own.
export const SEE = {
  // The window around the engram, in screen-plane metres: half its width, how far below the feet and above the head
  // it reaches, and the soft edge over which the cut fades out.
  half: 0.42,
  below: 0.25,
  height: 1.95,
  above: 0.2,
  soft: 0.18,
  // Only what stands in front of the engram is cut, and nothing at floor level.
  front: 0.05,
  floor: 0.03,
  keep: GHOST_OPACITY,
  rate: 6,
};

type Basis = { right: THREE.Vector3; up: THREE.Vector3; toCam: THREE.Vector3 };

const uniforms = {
  uSeeOn: { value: 0 },
  uSeeAt: { value: new THREE.Vector3() },
  uSeeRight: { value: SCREEN_RIGHT.clone() },
  uSeeUp: { value: SCREEN_UP.clone() },
  uSeeToCam: { value: ISO.clone() },
  uSeeBox: { value: new THREE.Vector4() },
  uSeeViewInverse: { value: new THREE.Matrix4() },
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// The window's extent along screen up for a body standing at the actor's feet.
function box(up: THREE.Vector3): THREE.Vector4 {
  const head = SEE.height * up.y;
  return new THREE.Vector4(SEE.half, -SEE.below, head + SEE.above, SEE.soft);
}

// How much of a surface at world point `p` is kept (1 = opaque, SEE.keep = fully cut) for an actor standing at `at`,
// seen along `basis`. The shader below computes exactly this.
export function seeKeep(p: THREE.Vector3, at: THREE.Vector3, on = 1, basis: Basis = { right: SCREEN_RIGHT, up: SCREEN_UP, toCam: ISO }): number {
  if (on <= 0 || p.y <= SEE.floor) return 1;
  const v = p.clone().sub(at);
  if (v.dot(basis.toCam) <= SEE.front) return 1;
  const b = box(basis.up);
  const sx = Math.abs(v.dot(basis.right));
  const sy = v.dot(basis.up);
  const d = Math.max(sx - b.x, b.y - sy, sy - b.z, 0);
  const t = Math.min(Math.max(d / b.w, 0), 1);
  const inside = (1 - t * t * (3 - 2 * t)) * on;
  return 1 + (SEE.keep - 1) * inside;
}

const VERT_HEAD = "uniform mat4 uSeeViewInverse;\nvarying vec3 vSeeWorld;";
const FRAG_HEAD = `uniform float uSeeOn;
uniform vec3 uSeeAt;
uniform vec3 uSeeRight;
uniform vec3 uSeeUp;
uniform vec3 uSeeToCam;
uniform vec4 uSeeBox;
varying vec3 vSeeWorld;
float seeBayer(vec2 c) {
  int i = int(mod(c.x, 4.0)) + 4 * int(mod(c.y, 4.0));
  float m[16] = float[16](${BAYER.map((v) => v.toFixed(5)).join(", ")});
  return m[i];
}`;
const FRAG_CUT = `
  if (uSeeOn > 0.0 && vSeeWorld.y > ${SEE.floor.toFixed(3)}) {
    vec3 seeV = vSeeWorld - uSeeAt;
    if (dot(seeV, uSeeToCam) > ${SEE.front.toFixed(3)}) {
      float seeX = abs(dot(seeV, uSeeRight));
      float seeY = dot(seeV, uSeeUp);
      float seeD = max(max(seeX - uSeeBox.x, uSeeBox.y - seeY), max(seeY - uSeeBox.z, 0.0));
      float seeIn = (1.0 - smoothstep(0.0, uSeeBox.w, seeD)) * uSeeOn;
      float seeKeep = mix(1.0, ${SEE.keep.toFixed(3)}, seeIn);
      if (seeBayer(gl_FragCoord.xy) >= seeKeep) discard;
    }
  }`;

const PATCHED = "seeThrough";

// Adds the cut to one material, after whatever it already does to its shader. Idempotent.
export function seeThrough(material: THREE.Material): void {
  if (material.userData[PATCHED]) return;
  material.userData[PATCHED] = true;
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${VERT_HEAD}`).replace("#include <project_vertex>", "#include <project_vertex>\n\tvSeeWorld = (uSeeViewInverse * mvPosition).xyz;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${FRAG_HEAD}`).replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>${FRAG_CUT}`);
  };
  material.customProgramCacheKey = () => `${key()}|see`;
  material.needsUpdate = true;
}

export function seesThrough(material: THREE.Material): boolean {
  return !!material.userData[PATCHED];
}

// How much of a surface drawn with `material` at world point `p` the screen keeps this frame, the engram at `at` on
// the station floor (null when it is not, so nothing is cut): the shader's own rule (seeKeep) for a material that
// carries the cut, 1 for any other (a house piece, a noSeeThrough backdrop with its own material). For the gates, so
// they see what the screen shows; the cut eased fully in, as it is while the engram stays on the station floor.
export function keptAt(material: THREE.Material, p: THREE.Vector3, at: { x: number; z: number } | null): number {
  if (!at || !seesThrough(material)) return 1;
  return seeKeep(p, new THREE.Vector3(at.x, 0, at.z), 1);
}

// Every material drawn under `root`. A mesh that must never be cut (a backdrop) sets `userData.noSeeThrough = true` and
// draws with a material of its own, since the cut belongs to the material.
export const NO_SEE_THROUGH = "noSeeThrough";
export function seeThroughAll(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o.userData[NO_SEE_THROUGH]) return;
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const one of Array.isArray(m) ? m : [m]) seeThrough(one);
  });
}

const right = new THREE.Vector3();
const up = new THREE.Vector3();
const back = new THREE.Vector3();

// Each frame: where the engram stands (null when it is not on the station floor) and the camera it is seen through.
// The cut eases in and out so walls fade rather than pop.
export function updateSeeThrough(camera: THREE.Camera, at: { x: number; z: number } | null, dt: number): boolean {
  const want = at ? 1 : 0;
  const u = uniforms;
  const k = 1 - Math.exp(-SEE.rate * Math.max(0, dt));
  const next = dt >= 1 ? want : u.uSeeOn.value + (want - u.uSeeOn.value) * k;
  u.uSeeOn.value = Math.abs(next - want) < 0.01 ? want : next;
  if (at) u.uSeeAt.value.set(at.x, 0, at.z);
  camera.updateMatrixWorld();
  camera.matrixWorld.extractBasis(right, up, back);
  u.uSeeRight.value.copy(right).normalize();
  u.uSeeUp.value.copy(up).normalize();
  u.uSeeToCam.value.copy(back).normalize();
  u.uSeeBox.value.copy(box(u.uSeeUp.value));
  u.uSeeViewInverse.value.copy(camera.matrixWorld);
  return u.uSeeOn.value !== want;
}

export const SEE_UNIFORMS = uniforms;
