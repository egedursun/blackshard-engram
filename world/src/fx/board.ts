import * as THREE from "three";
import { decorPlacements } from "../items/catalog";
import { BOARD_NAME, LAMP, statusLamps } from "../items/robots";
import type { DockLight } from "../protocol";
import { BRAND } from "../scene/theme";

export const LAMP_COLORS: Record<DockLight, string> = { docked: BRAND.success, on_duty: BRAND.cyan, stopped: BRAND.warning };

export type BoardLayer = { group: THREE.Group; shown: (DockLight | null)[]; update(lights: readonly (DockLight | null)[]): void };

export function boardLayer(): BoardLayer {
  const group = new THREE.Group();
  group.name = "fx.board";
  const shown: (DockLight | null)[] = [];
  const lamps: THREE.Mesh[] = [];
  const geo = new THREE.PlaneGeometry(LAMP.size, LAMP.size);
  for (const p of decorPlacements().filter((d) => d.kind === BOARD_NAME)) {
    const holder = new THREE.Group();
    holder.position.set(p.x, 0, p.z);
    holder.rotation.y = p.yaw;
    group.add(holder);
    statusLamps({ w: p.w, d: p.d, glass: p.glass, variant: p.variant }).forEach((at, k) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: LAMP_COLORS.docked, emissive: LAMP_COLORS.docked, emissiveIntensity: 1.3, roughness: 0.4 }));
      m.name = `fx.board.lamp${k}`;
      m.position.set(at[0], at[1], at[2] + LAMP.lift);
      m.visible = false;
      holder.add(m);
      lamps[k] = m;
    });
  }
  return {
    group,
    shown,
    update(lights) {
      lamps.forEach((m, k) => {
        const l = lights[k] ?? null;
        if (shown[k] === l) return;
        shown[k] = l;
        m.visible = l !== null;
        if (!l) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.color.set(LAMP_COLORS[l]);
        mat.emissive.set(LAMP_COLORS[l]);
      });
    },
  };
}
