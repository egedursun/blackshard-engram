import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { room } from "../layout";

export const ISO_DIRECTION = new THREE.Vector3(1, 1, 1).normalize();
export const ROOM_VIEW_HEIGHT = 9.0;
export const DESK_VIEW_HEIGHT = 3.4;
export const CLOSE_VIEW_HEIGHT = 1.85;

export type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  key: THREE.DirectionalLight;
  resize(): void;
  frame(target: THREE.Vector3, viewHeight: number): void;
};

export function buildStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;

  const hemi = new THREE.HemisphereLight("#ffffff", "#c3ccd8", 1.35);
  scene.add(hemi);

  const key = new THREE.DirectionalLight("#fff6ec", 2.1);
  key.position.set(room.w / 2 - 4.5, 11, room.d / 2 + 6.5);
  key.target.position.set(room.w / 2, 0, room.d / 2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 5;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  const sc = key.shadow.camera;
  sc.left = -7.5;
  sc.right = 7.5;
  sc.top = 7.5;
  sc.bottom = -7.5;
  sc.near = 1;
  sc.far = 30;
  scene.add(key, key.target);

  const fill = new THREE.DirectionalLight("#cfe0ff", 0.65);
  fill.position.set(room.w / 2 + 7, 6, room.d / 2 + 2);
  fill.target.position.set(room.w / 2, 0, room.d / 2);
  scene.add(fill, fill.target);

  const windowGlow = new THREE.PointLight("#9cc4ff", 0.9, 6, 1.6);
  windowGlow.position.set(3.4, 1.8, 0.5);
  scene.add(windowGlow);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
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

  return {
    renderer,
    scene,
    camera,
    key,
    resize,
    frame(target: THREE.Vector3, viewHeight: number) {
      if (viewHeight !== viewH) {
        viewH = viewHeight;
        resize();
      }
      camera.position.copy(target).addScaledVector(ISO_DIRECTION, 40);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
    },
  };
}
