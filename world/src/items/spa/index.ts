import { OPEN_FRONT } from "../access-rules";
import type { ModelSpec } from "../spec";
import { bambooPlanter, lantern, mosaicPanel, oilTrolley, planterIsland, robeBench, showerColumn, sideTable, towelShelf, towelWarmer, waterWall } from "./decor";
import { chairModel, changingModel, loungerModel, poolModel, saunaModel, steamModel, tableModel, tubModel } from "./models";

export const ITEMS: Record<string, ModelSpec> = {
  swimming_pool: { build: poolModel, flat: true },
  jacuzzi: { build: tubModel },
  sauna: { build: saunaModel, access: OPEN_FRONT },
  steam_room: { build: steamModel, access: OPEN_FRONT },
  pool_lounger: { build: loungerModel },
  massage_table: { build: tableModel },
  massage_chair: { build: chairModel },
  changing_cabin: { build: changingModel, access: OPEN_FRONT },
};

export const DECOR: Record<string, ModelSpec> = {
  "havlu rafi": { build: towelShelf, front: "wall" },
  "tas su duvari": { build: waterWall, front: "wall" },
  "tas saksi adasi": { build: planterIsland, front: "none" },
  "dus kolonu": { build: showerColumn, front: "south" },
  "sezlong sehpasi": { build: sideTable, front: "none" },
  "bornoz banki": { build: robeBench, front: "wall" },
  "masaj arabasi": { build: oilTrolley, front: "west" },
  "havlu isitici": { build: towelWarmer, front: "wall" },
  "bambu saksisi": { build: bambooPlanter, front: "none" },
  "mozaik panel": { build: mosaicPanel, front: "wall" },
  "spa lambasi": { build: lantern, front: "none" },
};
