
export const ENCLOSED = new Set(["shower", "toilet", "cryo_in", "cryo_out"]);

export const CROUCH = new Set(["trash", "laundry", "dust", "drawing_search", "exercise.jump_rope", "exercise.punch_bag", "exercise.treadmill", "exercise.pull_up", "yoga"]);

export const BENT_KNEES: Record<string, string> = {
  yoga: "Yoga's crescent lunge and warrior II bend the front knee deep while the body stays upright, and stepping into and out of them softens the standing knee before the hips sink, as yoga is taught; the straight-knee rule for standing moves does not hold for these poses, while every other joint limit still applies.",
};

const LIST: [string, string][] = [
];

export const PENDING = new Map<string, Set<string>>();
for (const [id, rule] of LIST) PENDING.set(id, new Set([...(PENDING.get(id) ?? []), rule]));

export function pending(id: string, rule: string): boolean {
  return !process.env.MOVES && !!PENDING.get(id)?.has(rule);
}
