import * as THREE from "three";
import { GEM, TONES, mixHex } from "../../scene/theme";
import type { TrailDot } from "./plan";

export const MOP_FX = {
  trail: { y: 0.021, w: 0.3, d: 0.3, wet: 0.07, colour: mixHex(GEM.teal, GEM.ice, 0.35) },
  scan: { y: 0.026, level: 0.7, inset: 0.15, ring: 0.05, dots: 0.25, turns: 2, wake: 1.4 },
};

const SCAN_VERT = `
varying vec2 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SCAN_FRAG = `
uniform vec2 uOrigin;
uniform vec4 uRoom;
uniform float uRadius;
uniform float uReach;
uniform float uTurn;
uniform float uEnvelope;
uniform float uLevel;
uniform float uRing;
uniform float uDots;
uniform float uWake;
uniform vec3 uSlice;
uniform vec3 uEdge;
varying vec2 vWorld;
void main() {
  vec2 p = vWorld;
  if (p.x < uRoom.x || p.y < uRoom.y || p.x > uRoom.z || p.y > uRoom.w) discard;
  vec2 rel = p - uOrigin;
  float d = length(rel);
  if (d > uRadius + uRing * 3.0) discard;
  float ring = exp(-pow((d - uRadius) / uRing, 2.0));
  float behind = d < uRadius ? exp(-(uRadius - d) / uWake) : 0.0;
  vec2 cell = fract(p / uDots) - 0.5;
  float dots = smoothstep(0.09, 0.05, length(cell));
  float a = atan(rel.x, rel.y);
  float lag = mod(uTurn - a, 6.2831853);
  float sweep = d < uRadius ? exp(-lag * 2.5) * (1.0 - d / max(uReach, 0.001)) : 0.0;
  vec2 e = min(p - uRoom.xy, uRoom.zw - p);
  float edge = d < uRadius ? smoothstep(0.05, 0.0, min(e.x, e.y)) * behind : 0.0;
  float glow = ring * 0.9 + dots * behind * 0.45 + sweep * 0.35 + edge * 0.6;
  float alpha = clamp(glow * uEnvelope * uLevel, 0.0, 1.0);
  vec3 colour = mix(uSlice, uEdge, clamp(edge + sweep * 0.3, 0.0, 1.0));
  gl_FragColor = vec4(colour * alpha, alpha);
}`;

export type Scan = { mesh: THREE.Mesh; material: THREE.ShaderMaterial };

export function scanEnvelope(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.3);
}

export function makeScan(): Scan {
  const S = MOP_FX.scan;
  const material = new THREE.ShaderMaterial({
    vertexShader: SCAN_VERT,
    fragmentShader: SCAN_FRAG,
    uniforms: {
      uOrigin: { value: new THREE.Vector2() },
      uRoom: { value: new THREE.Vector4() },
      uRadius: { value: 0 },
      uReach: { value: 1 },
      uTurn: { value: 0 },
      uEnvelope: { value: 0 },
      uLevel: { value: S.level },
      uRing: { value: S.ring },
      uDots: { value: S.dots },
      uWake: { value: S.wake },
      uSlice: { value: new THREE.Color(TONES.holo.slice) },
      uEdge: { value: new THREE.Color(TONES.holo.accent) },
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
  return { mesh, material };
}

export function scanReach(room: [number, number, number, number], at: { x: number; y: number }): number {
  const xs = [room[0], room[2]];
  const ys = [room[1], room[3]];
  return Math.max(...xs.flatMap((x) => ys.map((y) => Math.hypot(x - at.x, y - at.y))));
}

export function showScan(s: Scan, room: [number, number, number, number] | null, progress: number, at: { x: number; y: number } | null): void {
  if (!room || !at) {
    s.mesh.visible = false;
    return;
  }
  const S = MOP_FX.scan;
  const inner: [number, number, number, number] = [room[0] + S.inset, room[1] + S.inset, room[2] - S.inset, room[3] - S.inset];
  const reach = scanReach(inner, at);
  const t = Math.min(1, Math.max(0, progress));
  const u = s.material.uniforms;
  s.mesh.visible = true;
  s.mesh.position.set((inner[0] + inner[2]) / 2, S.y, (inner[1] + inner[3]) / 2);
  s.mesh.scale.set(Math.max(0.1, inner[2] - inner[0]), Math.max(0.1, inner[3] - inner[1]), 1);
  u.uOrigin.value.set(at.x, at.y);
  u.uRoom.value.set(inner[0], inner[1], inner[2], inner[3]);
  u.uReach.value = reach;
  u.uRadius.value = reach * (1 - Math.pow(1 - t, 2));
  u.uTurn.value = t * S.turns * Math.PI * 2;
  u.uEnvelope.value = scanEnvelope(t);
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
  float across = abs(vUv.x * 2.0 - 1.0);
  float blob = smoothstep(1.0, 0.35, across);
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
