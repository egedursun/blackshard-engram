import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { room } from "../layout";
import { CAMERA_DISTANCE, ISO } from "./camera";
import { useSmoothShadows } from "./shadows";
import { spaceBackground } from "./stars";
import type { LightState } from "./daylight";
import { LIGHTS, QUALITY, QUALITY_PRESETS, RENDER, RIM_OFFSET as RIM, type Quality } from "./theme";

export const ISO_DIRECTION = ISO;
export const ROOM_VIEW_HEIGHT = 12.6;
export const DESK_VIEW_HEIGHT = 3.4;
export const CLOSE_VIEW_HEIGHT = 1.85;
export const KEY_OFFSET = new THREE.Vector3(-15, 36, 21);
export const FILL_OFFSET = new THREE.Vector3(8, 6, 2);
export const SHADOW_MIN = 10;
export const RIM_OFFSET = new THREE.Vector3(RIM[0], RIM[1], RIM[2]);
export const SHADOW_MAX = 44;

export type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  key: THREE.DirectionalLight;
  setLight(state: LightState): void;
  resize(): void;
  aspect(): number;
  frameWidth(target: THREE.Vector3, width: number): void;
  frame(target: THREE.Vector3, viewHeight: number, direction?: THREE.Vector3, distance?: number): void;
  restored(fn: () => void): () => void;
};

export type Lit = { environment: THREE.Texture | null };

export function keepThroughLoss(canvas: EventTarget, scene: Lit, environment: () => THREE.Texture, shadows: { needsUpdate: boolean }): (fn: () => void) => () => void {
  const after = new Set<() => void>();
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => {
    const old = scene.environment;
    scene.environment = environment();
    old?.dispose();
    shadows.needsUpdate = true;
    for (const fn of [...after]) fn();
  });
  return (fn) => {
    after.add(fn);
    return () => after.delete(fn);
  };
}

export function buildStage(canvas: HTMLCanvasElement, quality: Quality = QUALITY): Stage {
  const preset = QUALITY_PRESETS[quality];
  useSmoothShadows();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance", stencil: true });
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatio));
  renderer.setClearColor(RENDER.backdrop[1], 0);
  document.body.style.background = spaceBackground(`radial-gradient(120% 90% at 50% 45%, ${RENDER.backdrop[0]} 0%, ${RENDER.backdrop[1]} 100%)`, window.devicePixelRatio || 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = RENDER.toneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const environment = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const made = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return made;
  };
  scene.environment = environment();
  const restored = keepThroughLoss(canvas, scene, environment, renderer.shadowMap);
  scene.environmentIntensity = LIGHTS.environment;

  const cx = room.x + room.w / 2;
  const cz = room.y + room.d / 2;
  const hemi = new THREE.HemisphereLight(LIGHTS.hemiSky, LIGHTS.hemiGround, LIGHTS.hemi);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(LIGHTS.key, LIGHTS.keyIntensity);
  key.position.set(cx - 5, 12, cz + 7);
  key.target.position.set(cx, 0, cz);
  key.castShadow = true;
  key.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
  key.shadow.radius = preset.shadowRadius;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  const sc = key.shadow.camera;
  sc.left = -10;
  sc.right = 10;
  sc.top = 10;
  sc.bottom = -10;
  sc.near = 1;
  sc.far = 30;
  scene.add(key, key.target);

  const fill = new THREE.DirectionalLight(LIGHTS.fill, LIGHTS.fillIntensity);
  fill.position.set(cx + 8, 6, cz + 2);
  fill.target.position.set(cx, 0, cz);
  scene.add(fill, fill.target);

  const rim = new THREE.DirectionalLight(LIGHTS.rim, LIGHTS.rimIntensity);
  rim.position.set(cx, 0, cz).add(RIM_OFFSET);
  rim.target.position.set(cx, 0, cz);
  scene.add(rim, rim.target);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  let viewH = ROOM_VIEW_HEIGHT;

  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.left = (-viewH * aspect) / 2;
    camera.right = (viewH * aspect) / 2;
    camera.top = viewH / 2;
    camera.bottom = -viewH / 2;
    camera.updateProjectionMatrix();
  };

  const aspect = () => (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight);
  let shadowSpan = -1;
  const keyAt = KEY_OFFSET.clone();
  const fillAt = FILL_OFFSET.clone();
  const rimAt = RIM_OFFSET.clone();
  const seen = target0();
  const setLight = (s: LightState) => {
    applyLight({ hemi, key, fill, rim, scene, renderer }, s, { key: keyAt, fill: fillAt, rim: rimAt });
    if (seen.ok) light(seen.target, seen.height);
  };
  const light = (target: THREE.Vector3, viewHeight: number) => {
    seen.ok = true;
    seen.target.copy(target);
    seen.height = viewHeight;
    const span = Math.min(Math.max(viewHeight * aspect() * 0.62, SHADOW_MIN), SHADOW_MAX);
    key.position.copy(target).add(keyAt);
    key.target.position.copy(target);
    fill.position.copy(target).add(fillAt);
    fill.target.position.copy(target);
    rim.position.copy(target).add(rimAt);
    rim.target.position.copy(target);
    if (Math.abs(span - shadowSpan) > 0.25) {
      shadowSpan = span;
      sc.left = -span;
      sc.right = span;
      sc.top = span;
      sc.bottom = -span;
      sc.far = 100;
      sc.updateProjectionMatrix();
    }
  };
  const frame = (target: THREE.Vector3, viewHeight: number, direction: THREE.Vector3 = ISO_DIRECTION, distance = CAMERA_DISTANCE) => {
    if (viewHeight !== viewH) {
      viewH = viewHeight;
      resize();
    }
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    light(target, viewHeight);
  };

  return {
    renderer,
    scene,
    camera,
    key,
    setLight,
    resize,
    aspect,
    frame,
    restored,
    frameWidth(target: THREE.Vector3, width: number) {
      frame(target, width / aspect());
    },
  };
}

export type LightRig = {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  scene: THREE.Scene;
  renderer: { toneMappingExposure: number };
};

const UP = new THREE.Vector3(0, 1, 0);

export function applyLight(rig: LightRig, s: LightState, at: { key: THREE.Vector3; fill: THREE.Vector3; rim: THREE.Vector3 }): void {
  rig.hemi.color.copy(s.hemiSky);
  rig.hemi.groundColor.copy(s.hemiGround);
  rig.hemi.intensity = s.hemi;
  rig.key.color.copy(s.key);
  rig.key.intensity = s.keyIntensity;
  rig.fill.color.copy(s.fill);
  rig.fill.intensity = s.fillIntensity;
  rig.rim.color.copy(s.rim);
  rig.rim.intensity = s.rimIntensity;
  rig.scene.environmentIntensity = s.environment;
  rig.renderer.toneMappingExposure = s.exposure;
  at.key.copy(KEY_OFFSET).applyAxisAngle(UP, s.keyTurn);
  at.key.y *= s.keyLow;
  at.fill.copy(FILL_OFFSET).applyAxisAngle(UP, s.keyTurn);
  at.rim.copy(RIM_OFFSET).applyAxisAngle(UP, s.keyTurn);
}

function target0(): { ok: boolean; target: THREE.Vector3; height: number } {
  return { ok: false, target: new THREE.Vector3(), height: ROOM_VIEW_HEIGHT };
}
