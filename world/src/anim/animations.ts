import data from "../../assets/animations.json";

export type Beat = { id: string; at: number };

export type Animation = {
  id: string;
  group: "general" | "tool" | "activity" | "idle_time" | "chore";
  item: string | null;
  turn?: number;
  enter?: number;
  loop?: number;
  exit?: number;
  held: string | null;
  beats?: Beat[];
};

export const TOOL_TURN_MIN = 2;
export const TOOL_TURN_MAX = 4;

// The timing table as built ships one row of values per move (vite.config.ts shippedAnimations); in development and
// the tests it is the whole file. A null in a row is a field the move does not have, apart from `item` and `held`,
// whose null is their value.
export type ShippedTable = { keys: readonly string[]; rows: unknown[][] };
const ABSENT_WHEN_NULL = new Set(["turn", "enter", "loop", "exit", "beats"]);

export function expandAnimations(table: { animations: Animation[] } | ShippedTable): Animation[] {
  if ("animations" in table) return table.animations;
  return table.rows.map((row) => Object.fromEntries(table.keys.flatMap((k, i) => (row[i] === null && ABSENT_WHEN_NULL.has(k) ? [] : [[k, row[i]]]))) as Animation);
}

export const animations: Animation[] = expandAnimations(data as unknown as Parameters<typeof expandAnimations>[0]);

export function animation(id: string): Animation {
  const found = animations.find((a) => a.id === id);
  if (!found) throw new Error(`unknown animation: ${id}`);
  return found;
}

export function cycleSeconds(id: string): number {
  const a = animation(id);
  const s = a.turn ?? a.loop;
  if (s === undefined) throw new Error(`animation has no cycle: ${id}`);
  return s;
}

export function beat(id: string, beatId: string): number {
  const b = animation(id).beats?.find((x) => x.id === beatId);
  if (!b) throw new Error(`unknown beat: ${id}/${beatId}`);
  return b.at;
}

export function validate(list: Animation[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const a of list) {
    if (seen.has(a.id)) problems.push(`duplicate id ${a.id}`);
    seen.add(a.id);
    if (a.group === "tool") {
      if (a.item === null) problems.push(`${a.id}: tool animation needs an item`);
      if (a.turn === undefined) problems.push(`${a.id}: tool animation needs a turn`);
      else if (a.turn < TOOL_TURN_MIN || a.turn > TOOL_TURN_MAX) problems.push(`${a.id}: turn ${a.turn} outside ${TOOL_TURN_MIN}-${TOOL_TURN_MAX} s`);
    } else if (a.loop === undefined && a.turn === undefined) {
      problems.push(`${a.id}: needs loop or turn`);
    }
    const cycle = a.turn ?? a.loop ?? 0;
    let last = -1;
    for (const b of a.beats ?? []) {
      if (b.at < 0 || b.at >= cycle) problems.push(`${a.id}/${b.id}: beat outside cycle`);
      if (b.at <= last) problems.push(`${a.id}/${b.id}: beats out of order`);
      last = b.at;
    }
  }
  return problems;
}
