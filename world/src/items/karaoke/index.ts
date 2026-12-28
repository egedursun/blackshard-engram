import { OPEN_FRONT } from "../access-rules";
import type { ModelSpec, Placement } from "../spec";
import { acousticPanel, consoleRack, drinksTable, highTable, lobbySettee, neonSign, paSpeaker, songBoard, songPoster, songStand, songTable } from "./decor";
import { boothModel, discoModel, jukeboxModel, stageModel } from "./models";

export const HALL_REACH = 1.6;

export function discoAt(p: Pick<Placement, "x" | "z" | "yaw" | "d">): { x: number; z: number } {
  const reach = p.d / 2 + HALL_REACH;
  return { x: p.x + Math.sin(p.yaw) * reach, z: p.z + Math.cos(p.yaw) * reach };
}

export const ITEMS: Record<string, ModelSpec> = {
  karaoke_stage: {
    build: stageModel,
    access: OPEN_FRONT,
    extras: (p) => [{ key: "karaoke.disco", ...discoAt(p), yaw: 0, build: discoModel }],
  },
  karaoke_booth: { build: boothModel },
  jukebox: { build: jukeboxModel, access: OPEN_FRONT },
};

export const DECOR: Record<string, ModelSpec> = {
  "pa hoparloru": { build: paSpeaker, front: "north" },
  "karaoke konsolu": { build: consoleRack, front: "east" },
  "icecek masasi": { build: drinksTable, front: "none" },
  "yuksek masa": { build: highTable, front: "none" },
  "akustik panel": { build: acousticPanel, front: "wall" },
  "neon tabela": { build: neonSign, front: "wall" },
  "sarki afisi": { build: songPoster, front: "wall" },
  "lobi kanepesi": { build: lobbySettee, front: "wall" },
  "sarki sehpasi": { build: songTable, front: "none" },
  "sarki kitabi standi": { build: songStand, front: "north" },
  "sarki panosu": { build: songBoard, front: "wall" },
};
