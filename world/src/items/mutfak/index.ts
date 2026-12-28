import { stool } from "../makine/decor";
import { ITEMS as SALON } from "../salon";
import type { ModelSpec } from "../spec";
import { hinged } from "../access-rules";
import { bistroTable, breadBin, cookbookShelf, crates, flourBins, herbTower, jarRack, menuBoard, openShelves, panRail, produceStand, recipePoster, serviceCart, sillHerbs, spiceCart, windowBench } from "./decor";
import { counterModel, stoveModel } from "./models";
import { dishRack, fridgeModel, fryerModel, ovenModel, pantryModel, sinkModel, studioTable } from "./studio";

export const ITEMS: Record<string, ModelSpec> = {
  studio_fridge: { build: fridgeModel, access: hinged(2) },
  studio_pantry: { build: pantryModel, access: hinged(8) },
  studio_sink: { build: sinkModel },
  studio_counter: { build: counterModel },
  studio_stove: { build: stoveModel },
  fryer: { build: fryerModel },
  studio_oven: { build: ovenModel },
  studio_table: { ...SALON.dining_table, build: studioTable },
};

export const DECOR: Record<string, ModelSpec> = {
  "kiler sandigi": { build: crates, front: "wall" },
  "un kutulari": { build: flourBins, front: "wall" },
  "ekmek kutusu": { build: breadBin, front: "wall" },
  "kavanoz rafi": { build: jarRack, front: "wall" },
  "acik raf": { build: openShelves, front: "wall" },
  "tabak dolabi": { build: dishRack, front: "wall" },
  "tava askisi": { build: panRail, front: "wall" },
  "ot kulesi": { build: herbTower, front: "wall" },
  "baharat arabasi": { build: spiceCart, front: "none" },
  "menu panosu": { build: menuBoard, front: "wall" },
  "yemek kitabi rafi": { build: cookbookShelf, front: "wall" },
  "servis arabasi": { build: serviceCart, front: "none" },
  "pencere minderi": { build: windowBench, front: "wall" },
  "ot saksilari": { build: sillHerbs, front: "wall" },
  "meyve tezgahi": { build: produceStand, front: "none" },
  "tarif posteri": { build: recipePoster, front: "wall" },
  "bistro masasi": { build: bistroTable, front: "none" },
  "tezgah taburesi": { build: stool, front: "none" },
};
