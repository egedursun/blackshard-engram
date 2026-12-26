import * as bar from "./bar";
import * as books from "./books";
import * as command from "./command";
import { CORE, type PropBuild } from "./core";
import * as corridor from "./corridor";
import * as greenhouse from "./greenhouse";
import * as gamepad from "./gamepad";
import * as dartsPool from "./darts-pool";
import * as library from "./library";
import * as meeting from "./meeting";
import * as music from "./music";
import * as priv from "./private";
import * as review from "./review";
import * as robots from "./robots";
import * as salon from "./salon";
import * as tennis from "./tennis";
import * as terrace from "./terrace";
import * as workshop from "./workshop";

export const PROP_BUILDS: Record<string, PropBuild> = Object.assign({}, CORE, ...[library, review, command, workshop, meeting, salon, priv, corridor, robots, terrace, bar, gamepad, tennis, dartsPool, greenhouse, books, music].map((g) => g.PROPS));

export function addProps(more: Record<string, PropBuild>): void {
  Object.assign(PROP_BUILDS, more);
}

export function hasProp(kind: string): boolean {
  return kind in PROP_BUILDS;
}

export function buildProp(kind: string) {
  const b = PROP_BUILDS[kind];
  if (!b) throw new Error(`no prop: ${kind}`);
  return b();
}
