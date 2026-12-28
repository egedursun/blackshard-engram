import data from "../protocol/cooking.json";

export type CookStep = { id: string; moves: string[]; at: string };
export type CookMethod = { id: string; move: string; washes: boolean; cooking: boolean; steps: CookStep[]; sequence: CookStep[]; stations: string[] };
export type CookDish = { id: string; method: string; source: string; alt: boolean };
export type Cooking = {
  room: string;
  stations: string[];
  new_props: string[];
  approved_extras: { prop: string; spec: string }[];
  reused_props: string[];
  shared_moves: string[];
  start: CookStep[];
  end: CookStep[];
  methods: CookMethod[];
  menu: CookDish[];
};

export const COOKING = data as Cooking;

export const STUDIO = COOKING.room;

export function methodOf(id: string): CookMethod {
  const m = COOKING.methods.find((x) => x.id === id);
  if (!m) throw new Error(`unknown cooking method ${id}`);
  return m;
}

export function dishOf(id: string | null | undefined): CookDish | null {
  return COOKING.menu.find((d) => d.id === id) ?? null;
}

export function moveFor(d: CookDish, s: CookStep): string {
  return d.alt && s.moves.length > 1 ? s.moves[1] : s.moves[0];
}

export function dishesOf(method: string): CookDish[] {
  return COOKING.menu.filter((d) => d.method === method);
}

export function isCookMove(id: string | null | undefined): boolean {
  return !!id && COOKING.methods.some((m) => m.move === id);
}
