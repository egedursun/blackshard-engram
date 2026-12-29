import type { Box, KitchenEntry, Recipe, ServiceRobot, TenderEntry, Venue } from "./kafe.mjs";
// Kafe sokak's whole recipe: the café's, with the restaurant's and the bar's parts and robots added.
export type KafeSokak = Omit<Recipe, "service"> & { service: (ServiceRobot | KitchenEntry | TenderEntry)[] };
export declare function kafeSokak(v: Venue, at: (b: Box) => Box): KafeSokak;
export declare const RECIPES: Record<string, (v: Venue, at: (b: Box) => Box) => KafeSokak | Recipe>;
