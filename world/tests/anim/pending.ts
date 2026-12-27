
export const ENCLOSED = new Set(["shower", "toilet", "cryo_in", "cryo_out"]);

export const CROUCH = new Set(["trash", "laundry", "dust", "drawing_search", "exercise.jump_rope", "exercise.punch_bag", "exercise.treadmill", "exercise.pull_up"]);

const LIST: [string, string][] = [
];

export const PENDING = new Map<string, Set<string>>();
for (const [id, rule] of LIST) PENDING.set(id, new Set([...(PENDING.get(id) ?? []), rule]));

export function pending(id: string, rule: string): boolean {
  return !process.env.MOVES && !!PENDING.get(id)?.has(rule);
}
