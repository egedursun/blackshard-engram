import { MOVES } from "../../src/anim/kits";

const DESKS = new Set(["hacker_station", "microfilm", "editing_desk", "obsidian_table"]);

export const DESK_FACING = new Set(MOVES.filter((m) => m.item !== null && DESKS.has(m.item)).map((m) => m.id));

export const ENCLOSED = new Set(["shower", "toilet", "cryo_in", "cryo_out"]);

export const CROUCH = new Set(["laundry", "drawing_search", "exercise.jump_rope", "exercise.punch_bag", "exercise.treadmill", "exercise.pull_up"]);

const LIST: [string, string][] = [
];

export const PENDING = new Map<string, Set<string>>();
for (const [id, rule] of LIST) PENDING.set(id, new Set([...(PENDING.get(id) ?? []), rule]));

export function pending(id: string, rule: string): boolean {
  return !process.env.MOVES && !!PENDING.get(id)?.has(rule);
}
