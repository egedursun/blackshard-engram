import * as archery from "./archery";
import * as bowling from "./bowling";
import * as care from "./care";
import * as cinema from "./cinema";
import * as chores from "./chores";
import { BAR_KITS } from "./bar";
import * as command from "./command";
import * as corridor from "./corridor";
import * as dance from "./dance";
import * as gameroom from "./gameroom";
import * as general from "./general";
import * as greenhouse from "./greenhouse";
import * as hobby from "./hobby";
import * as kafe from "./kafe";
import * as barsokak from "./barsokak";
import * as kamp from "./kamp";
import * as karaoke from "./karaoke";
import * as cooking from "./cooking";
import * as library from "./library";
import * as meeting from "./meeting";
import * as music from "./music";
import * as galeri from "./galeri";
import * as nap from "./nap";
import * as park from "./park";
import * as plant from "./plant";
import * as plaj from "./plaj";
import * as priv from "./private";
import { CRYO } from "./private/cryo";
import * as review from "./review";
import * as robots from "./robots";
import * as salon from "./salon";
import * as spa from "./spa";
import * as tablet from "./tablet";
import * as terrace from "./terrace";
import type { Kit, MoveDef } from "./types";
import { useBake, type Table } from "../bake";
import { useSkirtSeat } from "../../character/clothes";
import { skirtSeat } from "./skirt-seat";
import "./chest-layers";
import fitBake from "./fit-bake.json";
import * as workshop from "./workshop";
import "../../fx/props/bar";
import "../../fx/props/books";
import "../../fx/props/chores";
import "../../fx/props/command";
import "../../fx/props/corridor";
import "../../fx/props/darts-pool";
import "../../fx/props/gamepad";
import "../../fx/props/greenhouse";
import "../../fx/props/hobby";
import "../../fx/props/library";
import "../../fx/props/makine";
import "../../fx/props/meeting";
import "../../fx/props/music";
import "../../fx/props/private";
import "../../fx/props/review";
import "../../fx/props/robots";
import "../../fx/props/tennis";
import "../../fx/props/workshop";

useBake(fitBake as Table);
useSkirtSeat(skirtSeat);

export const KITS: Kit[] = [general, robots, library, review, command, workshop, meeting, salon, priv, corridor, nap, music, terrace, gameroom, care, chores, cinema, hobby, greenhouse, bowling, archery, plant, dance, karaoke, spa, cooking, kafe, barsokak, park, galeri, plaj, kamp, tablet].flatMap((g) => g.KITS).concat(BAR_KITS);
// The tablet's bench moves sit with the benches' own moves (the park's, the gallery's and the beach's).
tablet.addBenches(KITS);

export const MOVES: MoveDef[] = KITS.flatMap((k) => (k.face ? k.moves.map((m) => Object.assign(m, { face: k.face, open: k.open, upright: k.upright })) : k.moves));

const byId = new Map(MOVES.map((m) => [m.id, m]));

export const HANDOFF: Record<string, { from: string; at: number }> = { cryo_out: { from: "cryo_in", at: "startAt" in byId.get("cryo_out")! ? 0 : CRYO.outEnter * CRYO.outEnterMarks[2] } };
const byKind = new Map(KITS.map((k) => [k.kind, k]));

export function move(id: string): MoveDef {
  const m = byId.get(id);
  if (!m) throw new Error(`no move: ${id}`);
  return m;
}

export function hasMove(id: string): boolean {
  return byId.has(id);
}

export function kitOf(kind: string): Kit | undefined {
  return byKind.get(kind);
}
