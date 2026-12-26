import { buildBow, buildFlute, buildGuitar, buildViolin } from "../../items/music";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const PROPS: Record<string, PropBuild> = {
  guitar: () => buildGuitar(),
  violin: () => buildViolin(),
  bow: () => buildBow(),
  flute: () => buildFlute(),
};

addProps(PROPS);
