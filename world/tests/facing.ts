import * as THREE from "three";
import { MOVES } from "../src/anim/kits";
import { spot } from "../src/anim/spots";
import { house } from "../src/house";
import { placed } from "../src/items/catalog";
import { angleGap, wrap, yawOf } from "../src/items/place";
import { USE } from "../src/items/use";
import { runFor } from "./anim/harness";

export const USE_STEP = 1 / 15;

export type UseRow = { item: string; kind: string; move: string; t: number; turn: number; aim: number };

function partBox(root: THREE.Object3D, name: string): THREE.Box3 | null {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name === name) box.union(new THREE.Box3().setFromObject(o));
  });
  return box.isEmpty() ? null : box;
}

export function usedKinds(): string[] {
  return [...new Set(MOVES.map((m) => m.item).filter((k): k is string => !!k && house.items.some((h) => h.item === k)))].sort();
}

export function useRows(): { rows: UseRow[]; missing: string[] } {
  const rows: UseRow[] = [];
  const missing: string[] = [];
  for (const h of house.items) {
    const use = USE[h.item];
    if (!use) continue;
    const s = spot(h.id);
    const part = use.ahead ?? use.behind ?? null;
    const box = part ? partBox(placed(s.place), part) : null;
    if (part && !box) {
      missing.push(`${h.id}: no part ${part}`);
      continue;
    }
    const phase = use.at ?? "loop";
    for (const m of MOVES.filter((x) => x.item === h.item && (!use.moves || use.moves.includes(x.id)))) {
      const run = runFor(m, h.id, { loops: 1 });
      const near = (x: number, y: number): [number, number] => (box ? [THREE.MathUtils.clamp(x, box.min.x, box.max.x), THREE.MathUtils.clamp(y, box.min.z, box.max.z)] : [x, y]);
      let best: { t: number; d: number; x: number; y: number; heading: number } | null = null;
      for (let t = 0; t <= m.enter + m.loop; t += USE_STEP) {
        const af = run.actor.at(t);
        if (af.phase !== phase) continue;
        const [px, pz] = near(af.x, af.y);
        const d = use.ahead ? Math.hypot(px - af.x, pz - af.y) : Math.abs(t - (m.enter + m.loop / 2));
        if (!best || d < best.d - 1e-6) best = { t, d, x: af.x, y: af.y, heading: af.heading };
      }
      if (!best) continue;
      const [px, pz] = near(best.x, best.y);
      const gap = Math.hypot(px - best.x, pz - best.y);
      const aim = gap < 1e-6 ? 0 : angleGap(use.ahead ? best.heading : best.heading + Math.PI, yawOf(px - best.x, pz - best.y));
      rows.push({ item: h.id, kind: h.item, move: m.id, t: best.t, turn: angleGap(wrap(best.heading - s.place.yaw), use.face), aim });
    }
  }
  return { rows, missing };
}
