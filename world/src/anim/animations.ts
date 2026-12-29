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

// The keys whose null is a value (no item, nothing in hand); any other null in a shipped row is a key the move has not.
export const ANIMATION_NULLABLE = ["item", "held"];

type Columns = { keys: readonly string[]; rows: unknown[][] };
type Table = { animations?: unknown[] } | Columns;

// The table as the build ships it (vite.config.ts shippedAnimations: columns of the keys the screen reads), or as the
// file holds it in development and tests (one object per move).
export function readAnimations(d: Table): Animation[] {
  if (!("rows" in d)) return (d.animations ?? []) as Animation[];
  return d.rows.map((row) => {
    const a: Record<string, unknown> = {};
    d.keys.forEach((k, i) => {
      const v = row[i];
      if (v === undefined || (v === null && !ANIMATION_NULLABLE.includes(k))) return;
      a[k] = v;
    });
    return a as Animation;
  });
}

export const animations: Animation[] = readAnimations(data as unknown as Table);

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
