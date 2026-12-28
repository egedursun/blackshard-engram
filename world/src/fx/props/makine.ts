import * as THREE from "three";
import { filterCartridge } from "../../items/makine/models";
import type { PropBuild } from "./core";
import { addProps } from "./index";

function cartridge(used: boolean): THREE.Group {
  const o = new THREE.Group();
  o.name = used ? "prop.filter.used" : "prop.filter.fresh";
  filterCartridge(o, used ? "prop.filter.used.body" : "prop.filter.fresh.body", used);
  return o;
}

export const PROPS: Record<string, PropBuild> = {
  "filter.used": () => cartridge(true),
  "filter.fresh": () => cartridge(false),
};

addProps(PROPS);
