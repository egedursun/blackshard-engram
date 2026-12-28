import * as THREE from "three";
import { P } from "../../items/spa/models";
import { G, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export function buildLadle(): THREE.Group {
  const g = new THREE.Group();
  g.name = "sauna_ladle";
  put(g, G.box(0.026, 0.026, 0.4), P.cedarDeep(), [0, 0, 0.12], { name: "ladle.handle" });
  put(g, G.bev(0.08, 0.05, 0.08, 0.01), P.cedarLight(), [0, -0.015, 0.34], { name: "ladle.bowl" });
  return g;
}

export const PROPS: Record<string, PropBuild> = {
  sauna_ladle: () => buildLadle(),
};

addProps(PROPS);
