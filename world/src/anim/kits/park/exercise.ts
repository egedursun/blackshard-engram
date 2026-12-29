import type { FxUpdate, Live, MoveDef } from "../types";

export const MOVES: MoveDef[] = [];

export const FX: Record<string, (live: Live) => FxUpdate> = {};
