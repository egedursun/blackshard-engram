import { OPEN_FRONT } from "../access-rules";
import type { ModelSpec } from "../spec";
import { cornerPlant, matRack, stretchCorner, stretchMats, studioStool, studioWall, towelRack, towerSpeaker, waterStation } from "./decor";
import { barreModel, benchModel, markModel, mirrorWall, soundModel } from "./models";

export const ITEMS: Record<string, ModelSpec> = {
  dance_mark: { build: markModel, flat: true },
  ballet_barre: { build: barreModel, variants: 2 },
  studio_sound: { build: soundModel, access: OPEN_FRONT },
  studio_bench: { build: benchModel },
};

export const DECOR: Record<string, ModelSpec> = {
  "ayna duvari": { build: mirrorWall, front: "south" },
  "kose bitkisi": { build: cornerPlant, front: "none" },
  "studyo duvari": { build: studioWall, front: "wall" },
  "su istasyonu": { build: waterStation, front: "wall" },
  "havlu askisi": { build: towelRack, front: "wall" },
  "kule hoparlor": { build: towerSpeaker, front: "north" },
  "esneme matlari": { build: stretchMats, front: "none" },
  "mat rafi": { build: matRack, front: "north" },
  tabure: { build: studioStool, front: "none" },
  "esneme kosesi": { build: stretchCorner, front: "north" },
};
