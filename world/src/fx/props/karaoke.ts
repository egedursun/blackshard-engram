import { buildMic } from "../../items/karaoke/models";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const PROPS: Record<string, PropBuild> = {
  karaoke_mic: () => buildMic(),
};

addProps(PROPS);
