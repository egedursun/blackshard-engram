import catalog from "../protocol/beverages.json";

export type Vessel = "tumbler" | "highball" | "juice" | "milk" | "smoothie" | "shake" | "shaker" | "kulhad" | "bubble" | "coconut" | "can" | "sport" | "demitasse" | "cup" | "latte" | "mug" | "teacup" | "chai" | "iced" | "gourd";

export type Prep =
  | "tap"
  | "can"
  | "bottle"
  | "carton"
  | "pitcher"
  | "blender"
  | "shaker"
  | "tin"
  | "sport"
  | "straw"
  | "pearls"
  | "shot"
  | "long"
  | "drip"
  | "milk"
  | "iced"
  | "cold_brew"
  | "frappe"
  | "teapot"
  | "chai"
  | "matcha"
  | "mate"
  | "cocoa"
  | "warm";

export type Top = "none" | "foam" | "cream" | "art" | "bubbles" | "crema" | "pearls";

export type Garnish = "none" | "lemon" | "lime" | "orange" | "mint" | "cinnamon" | "celery" | "cherry" | "leaf";

export type Served = "cold" | "hot";

export type Beverage = { id: string; tr: string; en: string; a: string; vessel: Vessel; prep: Prep; colour: string; ice: boolean; top: Top; garnish: Garnish };

export type Poured = Beverage & { served: Served };

export const VESSELS = catalog.vessels as Vessel[];

export const PREPS = catalog.preps as Prep[];

export const COLD: Poured[] = (catalog.cold as Beverage[]).map((b) => ({ ...b, served: "cold" }));

export const HOT: Poured[] = (catalog.hot as Beverage[]).map((b) => ({ ...b, served: "hot" }));

export const BEVERAGES: Poured[] = [...COLD, ...HOT];

export const CORNER_WINES = catalog.wines as string[];

export function beverage(id: string): Poured | undefined {
  return BEVERAGES.find((b) => b.id === id);
}

export function moveOf(b: Poured): string {
  return `${b.served === "cold" ? "drink" : "coffee"}.${b.id}`;
}

export function beverageOfMove(move: string | null | undefined): Poured | undefined {
  if (!move) return undefined;
  return BEVERAGES.find((b) => moveOf(b) === move);
}
