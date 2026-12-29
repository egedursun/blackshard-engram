import * as THREE from "three";
import { GEM, TONES, mixHex } from "../../scene/theme";
import { G } from "../kit";
import type { TrailDot } from "./plan";

export const MOP_FX = {
  trail: { y: 0.021, w: 0.32, d: 0.26, wet: 0.16, colour: mixHex(GEM.teal, GEM.ice, 0.35) },
  scan: { y: 0.026, grid: 0.5, band: 0.06, level: 0.85, inset: 0.15 },
  column: { r: 0.17, h: 0.46, y: 0.145, level: 0.55 },
};

const SCAN_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SCAN_FRAG = `
uniform float uProgress;
uniform float uLevel;
uniform vec2 uSize;
uniform vec3 uSlice;
uniform vec3 uEdge;
uniform float uGrid;
uniform float uBand;
varying vec2 vUv;
void main() {
  vec2 m = vUv * uSize;
  vec2 cell = abs(fract(m / uGrid) - 0.5);
  float grid = smoothstep(0.47, 0.5, max(cell.x, cell.y));
  float front = uProgress * uSize.y;
  float dist = front - m.y;
  float band = exp(-pow(dist / uBand, 2.0));
  float wake = dist > 0.0 ? exp(-dist / (uSize.y * 0.35)) : 0.0;
  vec2 e = min(vUv, 1.0 - vUv) * uSize;
  float edge = smoothstep(0.06, 0.0, min(e.x, e.y));
  float envelope = sin(3.14159265 * clamp(uProgress, 0.0, 1.0));
  vec3 colour = uSlice * (grid * 0.35 * wake + band * 1.2) + uEdge * edge * 0.4;
  float a = clamp((grid * 0.35 * wake + band + edge * 0.4) * envelope * uLevel, 0.0, 1.0);
  gl_FragColor = vec4(colour * a, a);
}`;

export type Scan = { mesh: THREE.Mesh; material: THREE.ShaderMaterial; column: THREE.Mesh };

export function makeScan(): Scan {
  const material = new THREE.ShaderMaterial({
    vertexShader: SCAN_VERT,
    fragmentShader: SCAN_FRAG,
    uniforms: {
      uProgress: { value: 0 },
      uLevel: { value: MOP_FX.scan.level },
      uSize: { value: new THREE.Vector2(1, 1) },
      uSlice: { value: new THREE.Color(TONES.holo.slice) },
      uEdge: { value: new THREE.Color(TONES.holo.accent) },
      uGrid: { value: MOP_FX.scan.grid },
      uBand: { value: MOP_FX.scan.band * 4 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    premultipliedAlpha: true,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.name = "fx.mop.scan";
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  mesh.visible = false;
  mesh.frustumCulled = false;
  const C = MOP_FX.column;
  const column = new THREE.Mesh(G.facet(C.r * 0.35, C.r, C.h, 12, true), new THREE.MeshBasicMaterial({ color: TONES.holo.beam, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
  column.name = "fx.mop.column";
  column.renderOrder = 3;
  column.visible = false;
  return { mesh, material, column };
}

export function showScan(s: Scan, room: [number, number, number, number] | null, progress: number, at: { x: number; y: number } | null): void {
  if (!room || !at) {
    s.mesh.visible = false;
    s.column.visible = false;
    return;
  }
  const inset = MOP_FX.scan.inset;
  const w = Math.max(0.1, room[2] - room[0] - 2 * inset);
  const d = Math.max(0.1, room[3] - room[1] - 2 * inset);
  s.mesh.visible = true;
  s.mesh.position.set((room[0] + room[2]) / 2, MOP_FX.scan.y, (room[1] + room[3]) / 2);
  s.mesh.scale.set(w, d, 1);
  s.material.uniforms.uSize.value.set(w, d);
  s.material.uniforms.uProgress.value = progress;
  s.column.visible = true;
  s.column.position.set(at.x, MOP_FX.column.y + MOP_FX.column.h / 2, at.y);
  (s.column.material as THREE.MeshBasicMaterial).opacity = MOP_FX.column.level * Math.sin(Math.PI * Math.min(1, Math.max(0, progress)));
}

const TRAIL_VERT = `
varying vec2 vUv;
varying float vLife;
void main() {
  vUv = uv;
  vLife = instanceColor.r;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const TRAIL_FRAG = `
uniform vec3 uTint;
uniform float uWet;
varying vec2 vUv;
varying float vLife;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float blob = smoothstep(1.0, 0.25, length(p));
  float wet = blob * vLife * uWet;
  gl_FragColor = vec4(mix(vec3(1.0), uTint, wet), 1.0);
}`;

export class Trail {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly c = new THREE.Color();

  constructor(readonly max: number) {
    const material = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      uniforms: { uTint: { value: new THREE.Color(MOP_FX.trail.colour) }, uWet: { value: MOP_FX.trail.wet } },
      transparent: true,
      depthWrite: false,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(MOP_FX.trail.w, MOP_FX.trail.d), material, max);
    this.mesh.name = "fx.mop.trail";
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  set(dots: TrailDot[], fade: number): void {
    const n = Math.min(dots.length, this.max);
    for (let k = 0; k < n; k++) {
      const d = dots[k];
      const life = Math.max(0, 1 - d.age / fade);
      this.q.setFromAxisAngle(this.up, d.heading).multiply(this.flat);
      this.m.compose(new THREE.Vector3(d.x, MOP_FX.trail.y, d.y), this.q, new THREE.Vector3(1, 1, 1));
      this.mesh.setMatrixAt(k, this.m);
      this.mesh.setColorAt(k, this.c.setRGB(life * life, 0, 0));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
