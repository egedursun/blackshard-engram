import { OPEN_FRONT } from "../access-rules";
import type { ModelSpec } from "../spec";
import { backstopModel, dividerModel, fenceModel, panelModel, quiverModel, rackModel, targetModel } from "./models";

export const ITEMS: Record<string, ModelSpec> = {
  archery_target: { build: targetModel, variants: 3 },
  bow_rack: { build: rackModel, access: OPEN_FRONT },
};

export const DECOR: Record<string, ModelSpec> = {
  "okculuk agi": { build: backstopModel, front: "east" },
  "guvenlik agi": { build: fenceModel, front: "south" },
  "serit ayirici": { build: dividerModel, front: "south" },
  "ok sehpasi": { build: quiverModel, front: "none", access: OPEN_FRONT },
  "hedef panosu": { build: panelModel, front: "south" },
};
