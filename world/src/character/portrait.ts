import * as THREE from "three";
import { RENDER } from "../scene/theme";
import { applyPose, idlePose } from "./pose";
import { buildRig } from "./rig";
import type { Look } from "./outfit";

export const PORTRAIT = {
  size: 256,
  fov: 30,
  eye: [0.34, 1.76, 1.2] as const,
  target: [0, 1.66, 0] as const,
  sky: "#f4f6ff",
  ground: "#3a4152",
  hemi: 1.25,
  key: 1.7,
  keyAt: [1.2, 2.6, 2.2] as const,
  keep: 8,
};

let renderer: THREE.WebGLRenderer | null | undefined;
const drawn = new Map<string, string>();

function canvasRenderer(): THREE.WebGLRenderer | null {
  if (renderer !== undefined) return renderer;
  try {
    const canvas = document.createElement("canvas");
    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1);
    r.setSize(PORTRAIT.size, PORTRAIT.size, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = RENDER.toneMapping;
    r.toneMappingExposure = RENDER.exposure;
    r.setClearColor(0x000000, 0);
    renderer = r;
  } catch {
    renderer = null;
  }
  return renderer;
}

export function portraitKey(look: Look): string {
  return JSON.stringify([look.body, look.build ?? "medium", look.outfit]);
}

export function portraitOf(look: Look): string | null {
  const key = portraitKey(look);
  const hit = drawn.get(key);
  if (hit) return hit;
  const r = canvasRenderer();
  if (!r) return null;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(PORTRAIT.sky, PORTRAIT.ground, PORTRAIT.hemi));
  const key_ = new THREE.DirectionalLight("#ffffff", PORTRAIT.key);
  key_.position.set(...PORTRAIT.keyAt);
  scene.add(key_);
  const rig = buildRig(look);
  applyPose(rig, idlePose(0));
  scene.add(rig.root);
  const camera = new THREE.PerspectiveCamera(PORTRAIT.fov, 1, 0.05, 10);
  camera.position.set(...PORTRAIT.eye);
  camera.lookAt(...PORTRAIT.target);
  r.render(scene, camera);
  const url = r.domElement.toDataURL("image/png");
  scene.remove(rig.root);
  drawn.set(key, url);
  if (drawn.size > PORTRAIT.keep) drawn.delete(drawn.keys().next().value as string);
  return url;
}
