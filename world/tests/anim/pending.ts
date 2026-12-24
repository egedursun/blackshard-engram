import { MOVES } from "../../src/anim/kits";

const DESKS = new Set(["hacker_station", "microfilm", "editing_desk", "obsidian_table"]);

export const DESK_FACING = new Set(MOVES.filter((m) => m.item !== null && DESKS.has(m.item)).map((m) => m.id));

export const ENCLOSED = new Set(["shower", "toilet", "cryo_in", "cryo_out"]);

export const CROUCH = new Set(["laundry", "drawing_search", "exercise.jump_rope", "exercise.punch_bag", "exercise.treadmill", "exercise.pull_up"]);

const LIST: [string, string][] = [
  ["bench", "surface"],
  ["chess", "surface"],
  ["console", "surface"],
  ["garden", "surface"],
  ["planet", "surface"],
  ["planter", "surface"],
  ["sculpture", "surface"],
  ["showcase", "surface"],
  ["compose", "surface"],
  ["song_search", "surface"],
  ["song_list", "surface"],
  ["song_open", "surface"],
  ["water_wall", "surface"],
  ["artifact_create.whiteboard", "surface"],
  ["artifact_view.whiteboard", "surface"],
  ["artifact_str_replace.whiteboard", "surface"],
  ["artifact_insert.whiteboard", "surface"],
  ["artifact_list.whiteboard", "surface"],
  ["artifact_export.whiteboard", "surface"],
  ["window_seat", "surface"],
  ["artifact_view.whiteboard", "seam"],
  ["artifact_create.typewriter", "facing"],
  ["artifact_view.typewriter", "limits"],
  ["artifact_view.typewriter", "facing"],
  ["artifact_str_replace.typewriter", "facing"],
  ["artifact_insert.typewriter", "facing"],
  ["artifact_list.typewriter", "facing"],
  ["artifact_export.typewriter", "facing"],
  ["artifact_create.whiteboard", "facing"],
  ["artifact_view.whiteboard", "facing"],
  ["artifact_str_replace.whiteboard", "facing"],
  ["artifact_insert.whiteboard", "facing"],
  ["artifact_list.whiteboard", "limits"],
  ["artifact_list.whiteboard", "squat"],
  ["artifact_list.whiteboard", "facing"],
  ["artifact_export.whiteboard", "facing"],
  ["draw", "limits"],
  ["draw", "facing"],
  ["drawing_search", "limits"],
  ["drawing_search", "facing"],
  ["drawing_list", "limits"],
  ["drawing_list", "facing"],
  ["drawing_view", "limits"],
  ["drawing_view", "facing"],
  ["song_search", "limits"],
  ["song_search", "facing"],
  ["song_list", "limits"],
  ["song_list", "facing"],
  ["song_open", "limits"],
  ["song_open", "facing"],
  ["stretch", "snaps"],
  ["queue", "snaps"],
  ["artifact_create.typewriter", "snaps"],
  ["artifact_str_replace.typewriter", "snaps"],
  ["artifact_insert.typewriter", "snaps"],
  ["artifact_list.typewriter", "snaps"],
  ["artifact_export.typewriter", "snaps"],
  ["artifact_view.whiteboard", "snaps"],
  ["artifact_export.whiteboard", "snaps"],
  ["drawing_search", "snaps"],
  ["compose", "snaps"],
  ["song_open", "snaps"],
  ["gallery", "snaps"],
  ["water_wall", "snaps"],
  ["console", "snaps"],
  ["planter", "snaps"],
  ["sculpture", "snaps"],
  ["window_seat", "snaps"],
  ["chess", "snaps"],
];

export const PENDING = new Map<string, Set<string>>();
for (const [id, rule] of LIST) PENDING.set(id, new Set([...(PENDING.get(id) ?? []), rule]));

export function pending(id: string, rule: string): boolean {
  return !process.env.MOVES && !!PENDING.get(id)?.has(rule);
}
