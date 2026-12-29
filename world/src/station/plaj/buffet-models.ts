import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import type { ModelSpec, Size } from "../../items/spec";
import { PLAJ_TONES as T } from "./theme";

// PLACEHOLDER (the buffet part replaces this file whole): the kiosk's counter and back fitting as plain teak blocks
// filling their footprints, so the station's model gates see every beach piece dressed.
function block(h: number): (s: Size) => THREE.Group {
  return (s) => {
    const g = new THREE.Group();
    put(g, G.bev(s.w - 0.02, h, s.d - 0.02, 0.01), mat(T.teak, { rough: 0.6 }), [0, h / 2, 0], { name: "plaj.buffet.block" });
    return g;
  };
}

export const ITEMS: Record<string, ModelSpec> = { plaj_buffet: { build: block(1.0) } };
export const DECOR: Record<string, ModelSpec> = { "plaj bufe arka tezgahi": { build: block(1.4), front: "south" }, "plaj bufe soguk ucu": { build: block(1.0), front: "south" } };
