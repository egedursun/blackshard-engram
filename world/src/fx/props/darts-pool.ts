import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { GAMEROOM_GEAR, GEAR_TONES, dartModel, poolCue } from "../../items/gameroom-gear";
import type { PropBuild } from "./core";
import { addProps } from "./index";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function cue(): THREE.Group {
  const o = g("pool_cue");
  const c = poolCue("prop.pool_cue.body");
  c.rotation.x = Math.PI / 2;
  c.traverse((m) => {
    if (m.name === "pool.tip") m.name = "prop.tip";
    else if (m.name === "pool.cue") m.name = (m as THREE.Mesh).position.y < 0 ? "prop.handle" : "prop.shaft";
  });
  o.add(c);
  return o;
}

function chalk(): THREE.Group {
  const o = g("pool_chalk");
  const s = GAMEROOM_GEAR.pool.chalkSize;
  put(o, G.box(s, s, s), mat(GEAR_TONES.chalk, { rough: 0.8 }), [0, 0, 0], { name: "prop.chalk" });
  return o;
}

function dart(k: number): PropBuild {
  return () => {
    const o = g(`dart.${k}`);
    o.add(dartModel(k, "prop"));
    return o;
  };
}

export const PROPS: Record<string, PropBuild> = {
  pool_cue: cue,
  pool_chalk: chalk,
  dart: dart(0),
  "dart.0": dart(0),
  "dart.1": dart(1),
  "dart.2": dart(2),
};

addProps(PROPS);
