import { stool } from "../makine/decor";
import { ITEMS as SALON } from "../salon";
import { ITEMS as CHORES } from "../chores";
import type { ModelSpec } from "../spec";
import { bistroTable, breadBin, cookbookShelf, crates, dishCabinet, flourBins, herbTower, jarRack, menuBoard, openShelves, panRail, produceStand, recipePoster, serviceCart, sillHerbs, spiceCart, windowBench } from "./decor";
import { counterModel, fryerModel, ovenModel, pantryModel, stoveModel } from "./models";

export const ITEMS: Record<string, ModelSpec> = {
  studio_fridge: SALON.fridge,
  studio_pantry: { build: pantryModel },
  studio_sink: CHORES.kitchen_sink,
  studio_counter: { build: counterModel },
  studio_stove: { build: stoveModel },
  fryer: { build: fryerModel },
  studio_oven: { build: ovenModel },
  studio_table: SALON.dining_table,
};

export const DECOR: Record<string, ModelSpec> = {
  "kiler sandigi": { build: crates, front: "wall" },
  "un kutulari": { build: flourBins, front: "wall" },
  "ekmek kutusu": { build: breadBin, front: "wall" },
  "kavanoz rafi": { build: jarRack, front: "wall" },
  "acik raf": { build: openShelves, front: "wall" },
  "tabak dolabi": { build: dishCabinet, front: "wall" },
  "tava askisi": { build: panRail, front: "wall" },
  "ot kulesi": { build: herbTower, front: "wall" },
  "baharat arabasi": { build: spiceCart, front: "none" },
  "menu panosu": { build: menuBoard, front: "wall" },
  "yemek kitabi rafi": { build: cookbookShelf, front: "wall" },
  "servis arabasi": { build: serviceCart, front: "none" },
  "pencere minderi": { build: windowBench, front: "wall" },
  "ot saksilari": { build: sillHerbs, front: "wall" },
  "meyve tezgahi": { build: produceStand, front: "wall" },
  "tarif posteri": { build: recipePoster, front: "wall" },
  "bistro masasi": { build: bistroTable, front: "none" },
  "tezgah taburesi": { build: stool, front: "none" },
};
