import catalog from "../protocol/bar.json";

export type GlassKind = "pint" | "wine" | "flute" | "rocks" | "highball" | "martini" | "coupe" | "margarita" | "sake" | "shot";

export type Ritual = "beer" | "wine" | "champagne" | "spirit" | "shaken" | "stirred" | "built" | "blended";

export type Touch = "none" | "tap" | "bottle" | "neat" | "rocks" | "muddle" | "salt_rim";

export type Garnish = "none" | "lime" | "lemon" | "orange" | "olive" | "mint" | "cherry" | "celery" | "pineapple" | "coffee";

export type Drink = { id: string; tr: string; en: string; glass: GlassKind; ritual: Ritual; touch: Touch; colour: string; ice: boolean; garnish: Garnish };

export const GLASSES = catalog.glasses as GlassKind[];

export const RITUALS = catalog.rituals as Ritual[];

export const DRINKS = catalog.drinks as Drink[];

export function drink(id: string): Drink | undefined {
  return DRINKS.find((d) => d.id === id);
}
