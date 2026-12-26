import * as care from "./care";
import { CORE, type PropBuild } from "./core";
import * as greenhouse from "./greenhouse";
import * as salon from "./salon";
import * as terrace from "./terrace";

export const PROP_BUILDS: Record<string, PropBuild> = Object.assign({}, CORE, ...[salon, terrace, greenhouse, care].map((g) => g.PROPS));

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
