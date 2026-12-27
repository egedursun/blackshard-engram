import * as THREE from "three";
import type { Batches } from "../scene/instancer";
import type { ModelSpec } from "./spec";

export type LateGroup = { ITEMS: Record<string, ModelSpec>; DECOR: Record<string, ModelSpec> };

export const LATE_ROOMS: Record<string, () => Promise<LateGroup>> = {
  sinema: () => import("./cinema"),
  muzik: () => import("./music"),
  okculuk: () => import("./archery"),
  bowling: () => import("./bowling"),
};

export function isLateRoom(room: string): boolean {
  return room in LATE_ROOMS;
}

export type Joined = Batches & { add(b: Batches): void; parts(): Batches[] };

export function joinBatches(first: Batches): Joined {
  const list: Batches[] = [first];
  const group = new THREE.Group();
  group.name = "items.all";
  group.add(first.group);
  const of = new Map<string, Batches>(first.owners().map((o) => [o, first]));
  const stats = { ...first.stats, copiesByKey: { ...first.stats.copiesByKey }, geometriesByKey: { ...first.stats.geometriesByKey } };
  let detail = true;
  const joined: Joined = {
    group,
    stats,
    add(b) {
      list.push(b);
      for (const o of b.owners()) of.set(o, b);
      group.add(b.group);
      b.setDetail(detail);
      for (const k of ["pieces", "variants", "geometries", "batches", "instances"] as const) stats[k] += b.stats[k];
      Object.assign(stats.copiesByKey, b.stats.copiesByKey);
      Object.assign(stats.geometriesByKey, b.stats.geometriesByKey);
    },
    parts: () => [...list],
    owners: () => [...of.keys()],
    setHidden(owner, hidden) {
      of.get(owner)?.setHidden(owner, hidden);
    },
    setDetail(on) {
      detail = on;
      for (const b of list) b.setDetail(on);
    },
    detailInstances: () => list.reduce((a, b) => a + b.detailInstances(), 0),
    ghost(owner) {
      return (of.get(owner) ?? first).ghost(owner);
    },
    update(time) {
      for (const b of list) b.update(time);
    },
    setSeason(mix) {
      for (const b of list) b.setSeason(mix);
    },
    seasonal: () => list.reduce((a, b) => a + b.seasonal(), 0),
    moving: (seen) => list.some((b) => b.moving(seen)),
    prototype(key) {
      for (const b of list) if (key in b.stats.copiesByKey) return b.prototype(key);
      return first.prototype(key);
    },
  };
  return joined;
}
