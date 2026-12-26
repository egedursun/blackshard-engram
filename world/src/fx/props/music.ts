import { buildBow, buildFlute, buildGuitar, buildViolin } from "../../items/music";
import type { PropBuild } from "./core";

export const PROPS: Record<string, PropBuild> = {
  guitar: () => buildGuitar(),
  violin: () => buildViolin(),
  bow: () => buildBow(),
  flute: () => buildFlute(),
};
