import * as THREE from "three";
import { HACKER } from "../../../items/command/komuta";
import { bentPlane, onArc } from "../../../items/command/parts";

export const SCREEN = {
  pool: 140,
  segment: 0.12,
  depth: 0.006,
  backdrop: 0.003,
  thick: 0.002,
  backdropColor: "#14263a",
  glow: 1.5,
};

type Bar = { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial };

export type Screen = {
  group: THREE.Group;
  y: number;
  w: number;
  h: number;
  begin(backdrop: number): void;
  bar(x: number, y: number, w: number, h: number, color: string, opacity?: number, glow?: number): void;
  end(): void;
};

const unit = new THREE.BoxGeometry(1, 1, 1);

export function screen(parent: THREE.Object3D, y: number, name: string): Screen {
  const group = new THREE.Group();
  group.name = `fx.screen.${name}`;
  parent.add(group);
  const backMat = new THREE.MeshStandardMaterial({ color: SCREEN.backdropColor, emissive: new THREE.Color("#1d4466"), emissiveIntensity: 0.55, roughness: 0.22, transparent: true, opacity: 1 });
  const back = new THREE.Mesh(bentPlane(HACKER.screenW, HACKER.screenH, HACKER.screenR), backMat);
  back.name = "fx.screen.backdrop";
  back.position.set(HACKER.userX, y, HACKER.screenZ + SCREEN.backdrop);
  back.visible = false;
  back.castShadow = false;
  group.add(back);
  const bars: Bar[] = [];
  for (let i = 0; i < SCREEN.pool; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: new THREE.Color("#ffffff"), emissiveIntensity: SCREEN.glow, roughness: 0.4, transparent: true, opacity: 1, depthWrite: false });
    const mesh = new THREE.Mesh(unit, mat);
    mesh.name = "fx.screen.bar";
    mesh.castShadow = false;
    mesh.visible = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    bars.push({ mesh, mat });
  }
  let used = 0;
  return {
    group,
    y,
    w: HACKER.screenW,
    h: HACKER.screenH,
    begin(backdrop) {
      used = 0;
      back.visible = backdrop > 0.01;
      backMat.opacity = Math.min(1, backdrop);
    },
    bar(x, by, w, h, color, opacity = 1, glow = SCREEN.glow) {
      if (opacity <= 0.01 || w <= 1e-4 || h <= 1e-4) return;
      const n = Math.max(1, Math.ceil(w / SCREEN.segment));
      for (let k = 0; k < n; k++) {
        if (used >= bars.length) return;
        place(bars[used++], x - w / 2 + (w / n) * (k + 0.5), by, w / n + 0.001, h, color, opacity, glow);
      }
    },
    end() {
      for (let i = used; i < bars.length; i++) bars[i].mesh.visible = false;
    },
  };
  function place(b: Bar, x: number, by: number, w: number, h: number, color: string, opacity: number, glow: number): void {
      const a = onArc(x, SCREEN.depth, HACKER.screenR);
      b.mesh.visible = true;
      b.mesh.position.set(HACKER.userX + a.x, y + by, HACKER.screenZ + a.z);
      b.mesh.rotation.set(0, a.yaw, 0);
      b.mesh.scale.set(w, h, SCREEN.thick);
      b.mat.color.set(color);
      b.mat.emissive.set(color);
      b.mat.emissiveIntensity = glow;
      b.mat.opacity = Math.min(1, opacity);
  }
}
