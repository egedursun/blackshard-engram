import catalog from "../protocol/snacks.json";

export type Menu = "snack" | "fruit";

export type SourceId = "fridge" | "pantry" | "bowl" | "basket";

export type Pack = "pouch" | "box" | "bowl" | "wrapper" | "cup" | "treat" | "whole" | "peel" | "bunch" | "half" | "slice";

export type Eat = "pick" | "bite" | "spoon";

export type Snack = { id: string; tr: string; en: string; en_a: string; menu: Menu; source: SourceId; item: string; pack: Pack; eat: Eat; shape: string; colour: string; accent: string };

export const SNACKS = catalog.snacks as Snack[];

export const SHAPES = catalog.shapes as string[];

export function snackOf(id: string): Snack | undefined {
  return SNACKS.find((s) => s.id === id);
}

export function moveId(s: Snack): string {
  return `${s.menu}.${s.id}`;
}

export function snackOfMove(move: string | null | undefined): Snack | undefined {
  if (!move) return undefined;
  const at = move.indexOf(".");
  if (at < 0) return undefined;
  const s = snackOf(move.slice(at + 1));
  return s && s.menu === move.slice(0, at) ? s : undefined;
}

export function kindOf(s: Snack, part?: "piece" | "spoon" | "cover"): string {
  return part ? `snack.${s.id}.${part}` : `snack.${s.id}`;
}

export function coverOf(s: Snack): "strip" | "lid" | "wrap" | "peel" | null {
  switch (s.pack) {
    case "pouch":
      return "strip";
    case "box":
    case "bowl":
    case "cup":
      return "lid";
    case "wrapper":
      return "wrap";
    case "peel":
      return "peel";
    default:
      return null;
  }
}
