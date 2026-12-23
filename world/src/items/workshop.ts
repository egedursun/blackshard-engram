import * as THREE from "three";
import { restingSeat } from "../anim/sequence";
import type { Pair } from "../house";
import { toItem, type Item } from "../layout";
import { toLocal } from "./place";
import type { ModelSpec, Placement } from "./spec";
import { buildTypewriter, placeChair } from "./typewriter";

function localItem(p: Placement): Item {
  const h = p.item!;
  const l = (q: Pair): Pair => toLocal(p, q[0], q[1]);
  return toItem({
    ...h,
    box: [-p.w / 2, -p.d / 2, p.w / 2, p.d / 2],
    stand: l(h.stand),
    look: l(h.look),
    pose: l(h.pose),
    pose_look: l(h.pose_look),
  });
}

function standIn(w: number, d: number): Item {
  return toItem({
    id: "typewriter.local",
    item: "typewriter",
    room: "atolye",
    name: "daktilo",
    box: [-w / 2, -d / 2, w / 2, d / 2],
    stand: [0, d / 2 + 0.45],
    look: [0, 0],
    pose: [0, d / 2 + 0.45],
    pose_look: [0, 0],
  });
}

export const ITEMS: Record<string, ModelSpec> = {
  typewriter: {
    build: (s) => buildTypewriter(standIn(s.w, s.d), false).group,
    extras: (p) => {
      const local = localItem(p);
      const holder = new THREE.Group();
      placeChair(holder, restingSeat(local));
      const [x, z] = [holder.position.x, holder.position.z];
      const c = Math.cos(p.yaw);
      const s = Math.sin(p.yaw);
      return [
        {
          key: "typewriter.chair",
          x: p.x + x * c + z * s,
          z: p.z - x * s + z * c,
          yaw: p.yaw + holder.rotation.y,
          build: () => {
            const tw = buildTypewriter(standIn(p.w, p.d), false);
            tw.chair.position.set(0, 0, 0);
            tw.chair.rotation.set(0, 0, 0);
            const g = new THREE.Group();
            g.add(tw.chair);
            return g;
          },
        },
      ];
    },
  },
};

export const DECOR: Record<string, ModelSpec> = {};
