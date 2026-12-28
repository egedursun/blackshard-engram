import { jukeboxFx, stageFx } from "./karaoke/fx";
import { jukebox } from "./karaoke/jukebox";
import { listen, sing } from "./karaoke/moves";
import type { Kit } from "./types";
import "../../fx/props/karaoke";

export const KITS: Kit[] = [
  { kind: "karaoke_stage", moves: [sing], fx: stageFx },
  { kind: "karaoke_booth", moves: [listen] },
  { kind: "jukebox", moves: [jukebox], fx: jukeboxFx },
];
