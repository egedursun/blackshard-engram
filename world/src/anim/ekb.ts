import type { Group } from "./kits/types";

export type EkbLine = { id: string; group: Group; item: string | null; section: "B.0" | "B.1" | "B.2" };

export const IN_PLACE = "in_place";

const general: [string, string | null][] = [
  ...["idle", "walk", "stretch", "think", "talk", "queue", "approval", "answer_wait", "error", "denied", "stopped", "engram_reply"].map((id): [string, null] => [id, null]),
  ["yawn", null],
  ["look_around", null],
  ["hands_in_pockets", null],
  ["sit_brief.bench", "bench"],
  ["sit_brief.sofa", "sofa"],
  ["sit_brief.window_seat", "window_seat"],
];

const life: [string, string][] = [
  ["eat", "synthesizer_food"],
  ["drink", "synthesizer_food"],
  ["sleep", "bed"],
  ["shower", "shower"],
  ["brush", "washbasin"],
  ["toilet", "toilet"],
  ["exercise.pull_up", "pull_up_bar"],
  ["exercise.weights", "weight_bench"],
  ["exercise.jump_rope", "jump_rope"],
  ["exercise.punch_bag", "punch_bag"],
  ["exercise.treadmill", "treadmill"],
  ["cryo_in", "cryo_pod"],
  ["cryo_out", "cryo_pod"],
];

const leisure: [string, string][] = [
  ["coffee", "coffee_machine"],
  ["snack", "fridge"],
  ["fruit", "kitchen_island"],
  ["lounge", "sofa"],
  ["spin", "swivel_chair"],
  ["puzzle", "coffee_table"],
  ["music", "music_player"],
  ["stargaze", "glass_wall"],
  ["plants", "plant_wall"],
  ["handheld", "armchair"],
  ["read", "bookshelf"],
  ["read.bed", "bed"],
  ["wine", "wine_corner"],
  ["wardrobe", "wardrobe"],
  ["mirror", "mirror"],
  ["aquarium", "aquarium"],
  ["swing", "hanging_chair"],
  ["telescope", "telescope"],
  ["laundry", "washing_machine"],
  ["chess", "chess_table"],
  ["planet", "planet_model"],
  ["gallery", "gallery"],
  ["garden", "garden_bench"],
  ["water_wall", "water_wall"],
  ["showcase", "showcase"],
  ["sculpture", "sculpture"],
  ["window_seat", "window_seat"],
  ["bench", "bench"],
  ["console", "console"],
  ["planter", "planter"],
  ["nap.sofa", "sofa"],
  ["nap.armchair", "armchair"],
  ["nap.swivel_chair", "swivel_chair"],
  ["nap.hanging_chair", "hanging_chair"],
  ["nap.window_seat", "window_seat"],
  ["tv", "tv"],
  ["cigarette", "ashtray_stand"],
  ["cigar", "cigar_chair"],
  ["tea", "samovar"],
  ["turkish_coffee", "sand_stove"],
  ["ice_cream", "ice_cream_counter"],
];

const tools: [string, string][] = [
  ...["ListIndexTool", "IndexMappingTool", "SearchIndexTool", "MsearchTool", "CountTool"].map((id): [string, string] => [id, "orb_cabinet"]),
  ...["life_save", "life_update", "life_forget"].map((id): [string, string] => [id, "orb_bench"]),
  ...["find_people", "read_person", "speaker_set", "person_update"].map((id): [string, string] => [id, "hologram"]),
  ...["see_own_face", "see_own_body"].map((id): [string, string] => [id, "scan_cabin"]),
  ...["search_photos", "list_photos", "view_photos"].map((id): [string, string] => [id, "light_table"]),
  ...["image_search", "image_list", "image_view"].map((id): [string, string] => [id, "magnet_board"]),
  ...["received_search", "received_list", "received_read", "file_send"].map((id): [string, string] => [id, "mail_tube"]),
  ...["doc_outline", "doc_search", "doc_read"].map((id): [string, string] => [id, "microfilm"]),
  ...["listen_audio", "describe_video", "describe_audio", "search_video", "search_audio"].map((id): [string, string] => [id, "editing_desk"]),
  ...["dna_overview", "dna_traits", "dna_health_risks", "dna_clinvar", "dna_drug_response", "dna_lookup"].map((id): [string, string] => [id, "dna_helix"]),
  ...["draw", "drawing_search", "drawing_list", "drawing_view"].map((id): [string, string] => [id, "drawing_table"]),
  ...["compose", "song_search", "song_list", "song_open"].map((id): [string, string] => [id, "synthesizer"]),
  ...["artifact_create", "artifact_view", "artifact_str_replace", "artifact_insert", "artifact_list", "artifact_export"].flatMap((id): [string, string][] => [
    [`${id}.typewriter`, "typewriter"],
    [`${id}.whiteboard`, "whiteboard"],
  ]),
  ...["ask_user", "stay_silent", "reach_out", "reach_out_list", "proactive_update"].map((id): [string, string] => [id, IN_PLACE]),
  ...["task_create", "task_update", "task_list"].map((id): [string, string] => [id, "kanban"]),
  ...["trigger_create", "trigger_update", "trigger_list", "trigger_history", "trigger_delete"].map((id): [string, string] => [id, "switch_panel"]),
  ["agent_run", "robot_station"],
  ...["agent_wait", "agent_stop", "parent_message", "agent_message", "agent_list", "agent_status"].map((id): [string, string] => [id, IN_PLACE]),
  ...[
    "shell_run",
    "shell_output",
    "shell_stop",
    "file_view",
    "file_create",
    "file_str_replace",
    "file_insert",
    "file_move",
    "file_delete",
    "file_open",
    "computer",
    "web_search",
    "web_fetch",
  ].map((id): [string, string] => [id, "hacker_station"]),
  ...[
    "engram_search",
    "engram_inspect",
    "engram_card",
    "engram_contact",
    "engram_save",
    "engram_list",
    "engram_delete",
    "engram_block",
    "engram_offer_make",
    "engram_offer_deliver",
    "engram_offer_accept",
    "engram_offer_decline",
    "engram_room_open",
    "engram_room_ask",
  ].map((id): [string, string] => [id, "obsidian_table"]),
  ["external_mcp", "plasma_core"],
];

const robot: [string, string][] = [
  ["robot_dock_out", "robot_bay"],
  ["robot_lift_up", "robot_bay"],
  ["robot_dock_in", "robot_bay"],
  ["robot_lift_down", "robot_bay"],
];

export const EK_B: EkbLine[] = [
  ...general.map(([id, item]): EkbLine => ({ id, group: "general", item, section: "B.0" })),
  ...life.map(([id, item]): EkbLine => ({ id, group: "activity", item, section: "B.1" })),
  ...leisure.map(([id, item]): EkbLine => ({ id, group: "idle_time", item, section: "B.1" })),
  ...tools.map(([id, item]): EkbLine => ({ id, group: "tool", item, section: "B.2" })),
  ...robot.map(([id, item]): EkbLine => ({ id, group: "robot", item, section: "B.2" })),
];

export const SHIPPED: Group[] = ["general", "activity", "idle_time", "tool", "robot"];

export function shipped(l: EkbLine): boolean {
  return SHIPPED.includes(l.group);
}

export const EXTRA_IDS: EkbLine[] = [
  { id: "codex", group: "tool", item: "hacker_station", section: "B.2" },
  { id: "kafe_sit", group: "activity", item: "kafe masasi", section: "B.1" },
  { id: "terrace_sit", group: "activity", item: "teras masasi", section: "B.1" },
  { id: "restaurant_sit", group: "activity", item: "restoran masasi", section: "B.1" },
  { id: "park_bench", group: "idle_time", item: "park banki", section: "B.1" },
  { id: "sunset_bench", group: "idle_time", item: "gun batimi banki", section: "B.1" },
  { id: "gallery_bench", group: "idle_time", item: "galeri banki", section: "B.1" },
  { id: "campfire", group: "idle_time", item: "kamp sandalyesi", section: "B.1" },
  { id: "sculpture_view", group: "idle_time", item: "sergi noktasi", section: "B.1" },
  { id: "fishing", group: "idle_time", item: "balik tutma yeri", section: "B.1" },
  { id: "beach_lounger", group: "idle_time", item: "plaj sezlongu", section: "B.1" },
  { id: "park_lounger", group: "idle_time", item: "park sezlongu", section: "B.1" },
  { id: "star_lounger", group: "idle_time", item: "yildiz sezlongu", section: "B.1" },
  { id: "camp_telescope", group: "idle_time", item: "kamp teleskobu", section: "B.1" },
  { id: "marshmallow", group: "idle_time", item: "marshmallow yeri", section: "B.1" },
  { id: "stone_skip", group: "idle_time", item: "tas sektirme", section: "B.1" },
];

export const CONTINUES = ["result_page"];

export const ALIASES: Record<string, string> = {
  chat_history: "reach_out_list",
  wake_settings: "proactive_update",
};

export const MULTI_STOP: Record<string, string[]> = {
  eat: ["synthesizer_food", "dining_table"],
  read: ["bookshelf", "armchair", "bookshelf"],
  "read.bed": ["bed.alt"],
  wine: ["wine_corner", "wine_corner.alt"],
  chess: ["chess_table", "chess_table.alt"],
  tea: ["samovar", "samovar.alt", "samovar"],
  turkish_coffee: ["sand_stove", "sand_stove.alt", "sand_stove"],
  ice_cream: ["ice_cream_counter", "ice_cream_counter.alt"],
  beach_lounger: ["plaj sezlongu.alt"],
  park_lounger: ["park sezlongu.alt"],
  star_lounger: ["yildiz sezlongu.alt"],
  marshmallow: ["marshmallow yeri", "marshmallow yeri.alt", "marshmallow yeri"],
};
