
export const ENCLOSED = new Set(["shower", "toilet", "cryo_in", "cryo_out"]);

export const CROUCH = new Set(["laundry", "drawing_search", "exercise.jump_rope", "exercise.punch_bag", "exercise.treadmill", "exercise.pull_up"]);

const LIST: [string, string][] = [
  ["life_forget", "head"],
  ["list_photos", "head"],
  ["shell_stop", "head"],
  ["file_move", "head"],
  ["task_create", "head"],
  ["task_list", "head"],
  ["trigger_create", "head"],
  ["drink", "head"],
  ["coffee", "head"],
  ["snack", "head"],
  ["fruit", "head"],
  ["sleep", "head"],
  ["exercise.weights", "head"],
  ["swing", "head"],
  ["agent_run", "head"],
  ["IndexMappingTool", "head"],
  ["CountTool", "head"],
  ["dna_overview", "head"],
  ["dna_traits", "head"],
  ["dna_health_risks", "head"],
  ["dna_clinvar", "head"],
  ["dna_drug_response", "head"],
  ["dna_lookup", "head"],
  ["file_send", "head"],
  ["image_search", "head"],
  ["image_list", "head"],
  ["image_view", "head"],
  ["external_mcp", "head"],
  ["artifact_create.typewriter", "head"],
  ["artifact_view.typewriter", "head"],
  ["artifact_str_replace.typewriter", "head"],
  ["artifact_insert.typewriter", "head"],
  ["artifact_list.typewriter", "head"],
  ["artifact_export.typewriter", "head"],
  ["artifact_create.whiteboard", "head"],
  ["artifact_view.whiteboard", "head"],
  ["artifact_str_replace.whiteboard", "head"],
  ["artifact_insert.whiteboard", "head"],
  ["artifact_list.whiteboard", "head"],
  ["artifact_export.whiteboard", "head"],
  ["drawing_search", "head"],
  ["puzzle", "head"],
  ["stargaze", "head"],
  ["plants", "head"],
  ["handheld", "head"],
  ["exercise.punch_bag", "head"],
  ["laundry", "head"],
  ["brush", "head"],
  ["wardrobe", "head"],
  ["aquarium", "head"],
  ["telescope", "head"],
  ["gallery", "head"],
  ["showcase", "head"],
  ["water_wall", "head"],
  ["planet", "head"],
  ["bench", "head"],
  ["window_seat", "head"],
];

export const PENDING = new Map<string, Set<string>>();
for (const [id, rule] of LIST) PENDING.set(id, new Set([...(PENDING.get(id) ?? []), rule]));

export function pending(id: string, rule: string): boolean {
  return !process.env.MOVES && !!PENDING.get(id)?.has(rule);
}
