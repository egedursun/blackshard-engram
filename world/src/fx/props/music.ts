import { buildBow, buildFlute, buildGuitar, buildViolin } from "../../items/music";
import { buildSleeve } from "../../items/music-room";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const PROPS: Record<string, PropBuild> = {
  guitar: () => buildGuitar(),
  violin: () => buildViolin(),
  bow: () => buildBow(),
  flute: () => buildFlute(),
  record_sleeve: () => buildSleeve(),
};

addProps(PROPS);
