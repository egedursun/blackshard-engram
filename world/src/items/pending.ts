import * as THREE from "three";
import { house } from "../house";
import { block, mat } from "./kit";
import type { ModelSpec } from "./spec";

const placeholder: ModelSpec = {
  build: (s) => {
    const g = new THREE.Group();
    block(g, s.w, 0.6, s.d, mat("#ff7a7a", { opacity: 0.6 }), [0, 0, 0]);
    block(g, 0.08, 0.3, 0.08, mat("#222222"), [0, 0.6, s.d / 2 - 0.04]);
    return g;
  },
};

export const ITEMS: Record<string, ModelSpec> = Object.fromEntries(house.items.map((i) => [i.item, placeholder]));
export const DECOR: Record<string, ModelSpec> = Object.fromEntries(house.obstacles.map((o) => [o.name, placeholder]));
