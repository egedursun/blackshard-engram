import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { room } from "../layout";
import { LIGHTS, RENDER } from "./theme";

export const ISO_DIRECTION = new THREE.Vector3(1, 1, 1).normalize();
export const ROOM_VIEW_HEIGHT = 12.6;
export const DESK_VIEW_HEIGHT = 3.4;
export const CLOSE_VIEW_HEIGHT = 1.85;
export const KEY_OFFSET = new THREE.Vector3(-15, 36, 21);
export const FILL_OFFSET = new THREE.Vector3(8, 6, 2);
export const SHADOW_MIN = 10;
export const MAX_PIXEL_RATIO = 1.5;
export const SHADOW_MAP = 2048;
export const SHADOW_MAX = 34;

export type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  key: THREE.DirectionalLight;
  resize(): void;
  aspect(): number;
  frameWidth(target: THREE.Vector3, width: number): void;
  frame(target: THREE.Vector3, viewHeight: number, direction?: THREE.Vector3, distance?: number): void;
};

export function buildStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: true, stencil: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = RENDER.toneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = LIGHTS.environment;

  const cx = room.x + room.w / 2;
  const cz = room.y + room.d / 2;
  const hemi = new THREE.HemisphereLight(LIGHTS.hemiSky, LIGHTS.hemiGround, LIGHTS.hemi);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(LIGHTS.key, LIGHTS.keyIntensity);
  key.position.set(cx - 5, 12, cz + 7);
  key.target.position.set(cx, 0, cz);
  key.castShadow = true;
  key.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  key.shadow.radius = 5;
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
  const light = (target: THREE.Vector3, viewHeight: number) => {
    const span = Math.min(Math.max(viewHeight * aspect() * 0.62, SHADOW_MIN), SHADOW_MAX);
    key.position.copy(target).add(KEY_OFFSET);
    key.target.position.copy(target);
    fill.position.copy(target).add(FILL_OFFSET);
    fill.target.position.copy(target);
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
  const frame = (target: THREE.Vector3, viewHeight: number, direction: THREE.Vector3 = ISO_DIRECTION, distance = 60) => {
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
    resize,
    aspect,
    frame,
    frameWidth(target: THREE.Vector3, width: number) {
      frame(target, width / aspect());
    },
  };
}
