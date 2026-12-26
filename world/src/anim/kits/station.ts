import type { Frame } from "../frame";
import { body, spotOf } from "./kit";
import { deskChair, deskMove, type DeskOpts } from "./review/common";
import { spot } from "../spots";
import type { Ctx, FxUpdate, Kit, Live, MoveDef } from "./types";
import { campfire, galleryBench, parkBench, sunsetBench } from "./station/seats";
import { fishFx, fishing, sculptureView } from "./station/spots";
import { beachLounger, parkLounger, starLounger } from "./station/lounger";
import { campTelescope } from "./station/scope";
import { marshFx, marshmallow } from "./station/roast";
import { skipFx, stoneSkip } from "./station/skip";

export const STATION_SIT = {
  loop: 6,
  gaze: [0.45, 0.95, 1.0, 0.5],
  lap: { side: 0.13, up: 0.6, ahead: 0.3 },
};

const OPTS: DeskOpts = { workGap: 0, extraIn: 0, extraOut: 0 };

function rest() {
  return (ctx: Ctx, f: Frame): Frame => {
    const s = spotOf(ctx);
    const G = STATION_SIT.gaze;
    f.look = { p: s.model(G[0], G[1], G[2]), w: G[3] };
    const L = STATION_SIT.lap;
    for (const [side, x] of [
      ["L", L.side],
      ["R", -L.side],
    ] as const)
      f.hands[side] = { p: body(f, [x, L.up, L.ahead]), w: 1, elbow: [x > 0 ? 0.6 : -0.6, -1, -0.3], wrist: [0.2, 0, x > 0 ? -0.15 : 0.15] };
    return f;
  };
}

function sit(id: string, item: string): MoveDef {
  return deskMove(id, item, STATION_SIT.loop, OPTS, rest(), {}, { group: "activity" });
}

function chairFx(live: Live): FxUpdate {
  const s = spot(live.id);
  return (st) => deskChair(live, st, s, OPTS);
}

export const KITS: Kit[] = [
  { kind: "kafe masasi", moves: [sit("kafe_sit", "kafe masasi")], fx: chairFx },
  { kind: "teras masasi", moves: [sit("terrace_sit", "teras masasi")], fx: chairFx },
  { kind: "restoran masasi", moves: [sit("restaurant_sit", "restoran masasi")], fx: chairFx },
  { kind: "park banki", moves: [parkBench] },
  { kind: "gun batimi banki", moves: [sunsetBench] },
  { kind: "galeri banki", moves: [galleryBench] },
  { kind: "kamp sandalyesi", moves: [campfire] },
  { kind: "sergi noktasi", moves: [sculptureView] },
  { kind: "balik tutma yeri", moves: [fishing], fx: fishFx },
  { kind: "plaj sezlongu", moves: [beachLounger] },
  { kind: "park sezlongu", moves: [parkLounger] },
  { kind: "yildiz sezlongu", moves: [starLounger] },
  { kind: "kamp teleskobu", moves: [campTelescope] },
  { kind: "marshmallow yeri", moves: [marshmallow], fx: marshFx },
  { kind: "tas sektirme", moves: [stoneSkip], fx: skipFx },
];
