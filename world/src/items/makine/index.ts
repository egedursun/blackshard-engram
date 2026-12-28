import { OPEN_FRONT, hinged } from "../access-rules";
import type { ModelSpec } from "../spec";
import { bufferTank, valveStation, fireCabinet, filterRack, manifold, pumpSkid, solarFeed, stool, techWall, toolCart, wallBench, workbench } from "./decor";
import { SCRUBBER } from "./dims";
import { batteryModel, consoleModel, panelModel, recyclerModel, scrubberModel } from "./models";

export const ITEMS: Record<string, ModelSpec> = {
  control_console: { build: consoleModel, access: OPEN_FRONT },
  power_panel: { build: panelModel, access: hinged(2) },
  water_recycler: { build: recyclerModel, access: OPEN_FRONT },
  oxygen_scrubber: { build: scrubberModel, access: { front: SCRUBBER.hatch.w / 2 + 0.35, doors: 0 } },
  battery_bank: { build: batteryModel },
};

export const DECOR: Record<string, ModelSpec> = {
  "teknik duvar": { build: techWall, front: "wall" },
  "devirdaim pompasi": { build: pumpSkid, front: "south" },
  "boru manifoldu": { build: manifold, front: "west" },
  "gunes besleme kutusu": { build: solarFeed, front: "west" },
  "yangin dolabi": { build: fireCabinet, front: "east" },
  "konsol taburesi": { build: stool, front: "none" },
  "tezgah taburesi": { build: stool, front: "none" },
  "yedek filtre rafi": { build: filterRack, front: "east" },
  "bakim tezgahi": { build: workbench, front: "east" },
  "duvar banki": { build: wallBench, front: "north" },
  "alet arabasi": { build: toolCart, front: "none" },
  "vana istasyonu": { build: valveStation, front: "south" },
  "oksijen tampon tanki": { build: bufferTank, front: "south" },
};
