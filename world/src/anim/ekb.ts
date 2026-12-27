import { BEVERAGES, CORNER_WINES, moveOf } from "../items/beverages";
import { SERVED, mealMove } from "../items/meals";
import { SNACKS, moveId } from "../items/snacks";
import { DRINKS } from "../items/drinks";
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
  ["guitar", "guitar"],
  ["violin", "violin"],
  ["piano", "piano"],
  ["harp", "harp"],
  ["flute", "flute"],
  ["cigarette", "ashtray_stand"],
  ["cigar", "cigar_chair"],
  ["tea", "samovar"],
  ["turkish_coffee", "sand_stove"],
  ["ice_cream", "ice_cream_counter"],
  ["face_wash", "washbasin"],
  ["shave", "washbasin"],
  ["beard_trim", "washbasin"],
  ["hair_comb", "washbasin"],
  ["hair_dry", "washbasin"],
  ["face_mask", "washbasin"],
  ["cream", "washbasin"],
  ["makeup", "vanity"],
  ["nail_clip", "vanity"],
  ["nail_polish", "vanity"],
  ["perfume", "vanity"],
  ["video_game", "game_console"],
  ["arcade", "arcade_cabinet"],
  ["pinball", "pinball_machine"],
  ["darts", "dartboard"],
  ["pool", "pool_table"],
  ["pool.duel", "pool_table"],
  ["table_tennis", "ping_pong_table"],
  ["table_tennis.duel", "ping_pong_table"],
  ["foosball", "foosball_table"],
  ["foosball.duel", "foosball_table"],
  ["knitting", "craft_table"],
  ["sewing", "craft_table"],
  ["jewellery", "craft_table"],
  ["calligraphy", "craft_table"],
  ["origami", "craft_table"],
  ["pottery", "pottery_wheel"],
  ["scale_model", "workbench"],
  ["wood_carving", "workbench"],
  ["painting", "easel"],
  ["model_train", "train_table"],
  ["jigsaw", "puzzle_table"],
  ["block_building", "puzzle_table"],
  ["juggling", "juggling_spot"],
  ["yoga", "yoga_mat"],
  ["meditation", "meditation_cushion"],
];

const chores: [string, string][] = [
  ["dishes", "kitchen_sink"],
  ["wipe_table", "kitchen_sink"],
  ["make_bed", "bed"],
  ["laundry", "washing_machine"],
  ["fold", "ironing_board"],
  ["iron", "ironing_board"],
  ["trash", "trash_bin"],
  ["sweep", "cleaning_closet"],
  ["dust", "cleaning_closet"],
  ["mop", "cleaning_closet"],
  ["clean_bathroom", "laundry_basket"],
  ["windows", "cleaning_closet"],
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
  ["pool.robot", "pool_table"],
  ["table_tennis.robot", "ping_pong_table"],
  ["foosball.robot", "foosball_table"],
  ["robot_lift_down", "robot_bay"],
];

export const EK_B: EkbLine[] = [
  ...general.map(([id, item]): EkbLine => ({ id, group: "general", item, section: "B.0" })),
  ...life.map(([id, item]): EkbLine => ({ id, group: "activity", item, section: "B.1" })),
  ...leisure.map(([id, item]): EkbLine => ({ id, group: "idle_time", item, section: "B.1" })),
  ...chores.map(([id, item]): EkbLine => ({ id, group: "chore", item, section: "B.1" })),
  ...tools.map(([id, item]): EkbLine => ({ id, group: "tool", item, section: "B.2" })),
  ...robot.map(([id, item]): EkbLine => ({ id, group: "robot", item, section: "B.2" })),
];

export const SHIPPED: Group[] = ["general", "activity", "idle_time", "chore", "tool", "robot"];

export function shipped(l: EkbLine): boolean {
  return SHIPPED.includes(l.group);
}

export const EXTRA_IDS: EkbLine[] = [
  { id: "codex", group: "tool", item: "hacker_station", section: "B.2" },
  { id: "board_game", group: "idle_time", item: "chess_table", section: "B.1" },
  { id: "darts_game", group: "idle_time", item: "dartboard", section: "B.1" },
  { id: "pool_game", group: "idle_time", item: "pool_table", section: "B.1" },
  ...BEVERAGES.map((b): EkbLine => ({ id: moveOf(b), group: b.served === "cold" ? "activity" : "idle_time", item: b.served === "cold" ? "synthesizer_food" : "coffee_machine", section: "B.1" })),
  ...CORNER_WINES.map((id): EkbLine => ({ id: `wine.${id}`, group: "idle_time", item: "wine_corner", section: "B.1" })),
  ...SNACKS.map((s): EkbLine => ({ id: moveId(s), group: "idle_time", item: s.item, section: "B.1" })),
  ...SERVED.map((m): EkbLine => ({ id: mealMove(m), group: "activity", item: "synthesizer_food", section: "B.1" })),
  ...DRINKS.map((d): EkbLine => ({ id: `bar.${d.id}`, group: "idle_time", item: "bar_counter", section: "B.1" })),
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
  wipe_table: ["kitchen_sink", "dining_table", "kitchen_sink"],
  laundry: ["laundry_basket", "washing_machine"],
  trash: ["trash_bin", "trash_chute", "trash_bin"],
  sweep: ["cleaning_closet", "dining_table", "cleaning_closet"],
  dust: ["cleaning_closet", "bookshelf", "cleaning_closet"],
  mop: ["cleaning_closet", "kitchen_island", "cleaning_closet"],
  clean_bathroom: ["laundry_basket", "shower", "laundry_basket"],
  windows: ["cleaning_closet", "glass_wall", "cleaning_closet"],
  make_bed: ["bed", "bed.alt"],
};
