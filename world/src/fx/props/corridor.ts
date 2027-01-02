import * as THREE from "three";
import { C, G, M, lensProfile, mat, put } from "../../items/kit";
import { TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const CAN = { body: 0.11, height: 0.15, top: -0.05, handle: 0.05, spout: [0, -0.04, 0.21] as [number, number, number] };
export const PIECE = { r: 0.014, h: 0.05 };
// A held Go stone: the 19×19 board's stone (items/go.ts goStoneRadius, GO_TABLE.stone.h), in the board's stone colours.
export const GO_STONE = { r: 0.0108, h: 0.008 };

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function piece(color: () => THREE.MeshStandardMaterial): THREE.Group {
  const o = g("chess_piece");
  put(o, G.lathe("prop.chess.piece", [[0, 0], [PIECE.r, 0], [PIECE.r, 0.005], [0.008, 0.012], [0.006, 0.036], [0.01, 0.042], [0.007, PIECE.h], [0, PIECE.h + 0.004]], 16), color(), [0, -0.02, 0]);
  return o;
}

function disc(name: string, color: () => THREE.MeshStandardMaterial, r: number, h: number): THREE.Group {
  const o = g(`${name}_piece`);
  put(o, G.cyl(r, r, h, 20), color(), [0, -0.02 + h / 2, 0]);
  return o;
}

function stone(color: () => THREE.MeshStandardMaterial): THREE.Group {
  const o = g("go_stone");
  const { r, h } = GO_STONE;
  put(o, G.lathe("prop.go.stone", lensProfile(r, h), 8), color(), [0, -0.02, 0]);
  return o;
}

export const PROPS: Record<string, PropBuild> = {
  watering_can: () => {
    const o = g("watering_can");
    const body = mat(C.sky, { rough: 0.35, metal: 0.2 });
    const cy = CAN.top - CAN.height / 2;
    put(o, G.cyl(CAN.body * 0.5, CAN.body * 0.56, CAN.height, 22), body, [0, cy, 0]);
    put(o, G.cyl(CAN.body * 0.46, CAN.body * 0.46, 0.008, 22), M.white(), [0, CAN.top + 0.004, 0]);
    put(o, G.torus(CAN.handle, 0.009, 16, Math.PI), body, [0, CAN.top, 0], { rot: [0, Math.PI / 2, 0] });
    const sx = CAN.spout[2] - 0.05;
    const sy = CAN.spout[1] - (cy - 0.04);
    const len = Math.hypot(sx, sy);
    put(o, G.cyl(0.011, 0.016, len, 10), body, [0, (cy - 0.04 + CAN.spout[1]) / 2, (0.05 + CAN.spout[2]) / 2], { rot: [Math.atan2(sx, sy), 0, 0] });
    put(o, G.cyl(0.026, 0.013, 0.03, 12), M.white(), [CAN.spout[0], CAN.spout[1], CAN.spout[2]], { rot: [Math.atan2(sx, sy), 0, 0] });
    return o;
  },
  chess_white: () => piece(M.white),
  chess_black: () => piece(M.ink),
  dama_white: () => disc("dama", M.white, 0.015, 0.007),
  dama_black: () => disc("dama", M.ink, 0.015, 0.007),
  checker_white: () => disc("checker", M.white, 0.0115, 0.006),
  checker_black: () => disc("checker", M.ink, 0.0115, 0.006),
  go_black: () => stone(() => mat(TONES.go.slate, { rough: 0.26 })),
  go_white: () => stone(() => mat(TONES.go.shell, { rough: 0.34 })),
};

addProps(PROPS);
