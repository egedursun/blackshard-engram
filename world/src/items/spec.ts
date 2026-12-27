import type * as THREE from "three";
import type { Box, HouseItem, HouseObstacle } from "../house";
import type { Access } from "./access-rules";

export type Size = {
  w: number;
  d: number;
  glass: boolean;
  variant: number;
};

export type Extra = {
  key: string;
  x: number;
  z: number;
  yaw: number;
  build: () => THREE.Group;
};

export type Facing = "cardinal" | "exact";

export type Front = "wall" | "stand" | "pose" | "none" | "north" | "south" | "east" | "west";

export type ModelSpec = {
  build: (s: Size) => THREE.Group;
  facing?: Facing;
  board?: boolean;
  variants?: number;
  extras?: (p: Placement) => Extra[];
  front?: Front;
  flat?: boolean;
  access?: Access;
};

export type Placement = {
  id: string;
  kind: string;
  source: "item" | "obstacle";
  index: number;
  box: Box;
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  glass: boolean;
  variant: number;
  key: string;
  item?: HouseItem;
  obstacle?: HouseObstacle;
};
