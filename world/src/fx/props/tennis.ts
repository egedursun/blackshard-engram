import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { GAMEROOM_GEAR, GEAR_TONES } from "../../items/gameroom-gear";
import type { PropBuild } from "./core";
import { addProps } from "./index";

const T = GAMEROOM_GEAR.table;

export const PADDLE = { blade: T.paddle, handle: T.handle, reach: T.paddle + T.handle / 2 - 0.01, thick: 0.008 };

function paddle(kind: string, rubber: string): PropBuild {
  return () => {
    const o = new THREE.Group();
    o.name = `prop.${kind}`;
    put(o, G.cyl(PADDLE.blade, PADDLE.blade, PADDLE.thick, 22), mat(rubber, { rough: 0.8 }), [0, 0, PADDLE.reach], { name: "prop.tip" });
    put(o, G.bev(0.03, 0.018, PADDLE.handle, 0.006), mat(GEAR_TONES.maple, { rough: 0.4 }), [0, 0, 0], { name: "prop.handle" });
    return o;
  };
}

export const PROPS: Record<string, PropBuild> = {
  paddle_red: paddle("paddle_red", GEAR_TONES.rubberRed),
  paddle_black: paddle("paddle_black", GEAR_TONES.rubberBlack),
};

addProps(PROPS);
