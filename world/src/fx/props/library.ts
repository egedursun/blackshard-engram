import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const MAGNIFIER = { handle: 0.13, lensR: 0.062, rim: 0.009 };
export const PHOTO = { w: 0.16, d: 0.125, image: [0.136, 0.1] as [number, number] };

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const PROPS: Record<string, PropBuild> = {
  magnifier: () => {
    const o = g("magnifier");
    const M2 = MAGNIFIER;
    put(o, G.cyl(0.012, 0.012, M2.handle, 12), M.dark(), [0, 0, M2.handle / 2], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.torus(M2.lensR + 0.004, M2.rim, 28), M.dark(), [0, 0, M2.handle + M2.lensR], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.cyl(M2.lensR, M2.lensR, 0.006, 28), mat(C.glass, { rough: 0.05, opacity: 0.35 }), [0, 0, M2.handle + M2.lensR]);
    return o;
  },
  photo: () => {
    const o = g("photo");
    put(o, G.box(PHOTO.w, 0.003, PHOTO.d), mat("#fbfaf4", { rough: 0.7 }), [0, 0, 0]);
    put(o, G.plane(PHOTO.image[0], PHOTO.image[1]), mat("#8b6cff", { rough: 0.3, glow: 0.6 }), [0, 0.0021, -0.004], { rot: [-Math.PI / 2, 0, 0] });
    put(o, G.circle(0.016, 16), M.white(), [0.035, 0.0024, -0.03], { rot: [-Math.PI / 2, 0, 0] });
    return o;
  },
};

addProps(PROPS);
