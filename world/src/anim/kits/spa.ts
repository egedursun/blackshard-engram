import { doorFx, ladleFx, poolFx, steamFx, tubFx, chairFx } from "./spa/fx";
import { sauna, steam } from "./spa/cabins";
import { massage, massageChair, massageRobot, poolside } from "./spa/rest";
import { swim } from "./spa/swim";
import { jacuzzi } from "./spa/tub";
import { wardrobeCabin } from "./spa/dress";
import type { Kit } from "./types";
import "../../fx/props/spa";

export const KITS: Kit[] = [
  { kind: "swimming_pool", moves: [swim], fx: poolFx },
  { kind: "pool_lounger", moves: [poolside] },
  { kind: "sauna", moves: [sauna], fx: (live) => ladleFx(live, doorFx(live)) },
  { kind: "steam_room", moves: [steam], fx: (live) => steamFx(live, doorFx(live)) },
  { kind: "jacuzzi", moves: [jacuzzi], fx: tubFx },
  { kind: "massage_table", moves: [massage, massageRobot] },
  { kind: "massage_chair", moves: [massageChair], fx: chairFx },
  { kind: "changing_cabin", moves: [wardrobeCabin], fx: doorFx },
];
