import { animations } from "./anim/animations";
import { EK_B, SHIPPED } from "./anim/ekb";
import { hasMove } from "./anim/kits";
import { house } from "./house";
import { DECOR_MODELS, ITEM_MODELS, PARTITIONS, registerLate } from "./items/catalog";
import * as hobbyRoom from "./items/hobby/index";

export type GateInput = {
  lines: { id: string; group: string }[];
  shipped: readonly string[];
  hasMove: (id: string) => boolean;
  timed: string[];
  items: string[];
  decor: string[];
  itemModels: string[];
  decorModels: string[];
};

export function buildProblems(input: GateInput): string[] {
  const timed = new Set(input.timed);
  const items = new Set(input.itemModels);
  const decor = new Set(input.decorModels);
  const out: string[] = [];
  for (const l of input.lines) {
    const ships = input.shipped.includes(l.group);
    if (ships && !input.hasMove(l.id)) out.push(`Ek B line ${l.id} has no animation`);
    if ((ships || l.group === "tool") && !timed.has(l.id)) out.push(`Ek B line ${l.id} has no entry in assets/animations.json`);
  }
  for (const k of new Set(input.items)) if (!items.has(k)) out.push(`item ${k} in layout/ev-yerlesimi.json has no model`);
  for (const k of new Set(input.decor)) if (!decor.has(k)) out.push(`decor ${k} in layout/ev-yerlesimi.json has no model`);
  return out;
}

export function shippedInput(): GateInput {
  return {
    lines: EK_B,
    shipped: SHIPPED,
    hasMove,
    timed: animations.map((a) => a.id),
    items: house.items.map((h) => h.item),
    decor: house.obstacles.filter((o) => !PARTITIONS[o.name]).map((o) => o.name),
    itemModels: Object.keys(ITEM_MODELS),
    decorModels: Object.keys(DECOR_MODELS),
  };
}

export function gateProblems(): string[] {
  registerLate(hobbyRoom);
  return buildProblems(shippedInput());
}
