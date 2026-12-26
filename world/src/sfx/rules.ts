import type { DayPart } from "../protocol/DayPart";

export type When = "enter" | "loop" | "exit";

export type Once = { kind: "once"; sounds: string[]; when: When; at: number; gain: number; layer: string[] };

export type Every = { kind: "every"; sounds: string[]; gap: [number, number]; first: number; gain: number; layer: string[] };

export type Bed = { kind: "bed"; sound: string; when: When[]; gain: number; fade: number };

export type Cue = Once | Every | Bed;

const list = (s: string | string[]): string[] => (typeof s === "string" ? [s] : s);

export const once = (sounds: string | string[], when: When, at: number, gain: number, layer: string | string[] = []): Once => ({ kind: "once", sounds: list(sounds), when, at, gain, layer: list(layer) });

export const every = (sounds: string | string[], gap: [number, number], gain: number, first = gap[0] / 2, layer: string | string[] = []): Every => ({ kind: "every", sounds: list(sounds), gap, first, gain, layer: list(layer) });

export const bed = (sound: string, gain: number, when: When[] = ["loop"], fade = 0.8): Bed => ({ kind: "bed", sound, when, gain, fade });

export const SFX_ROUTE = "/sfx/";

export const SFX_TRIM_MAX = 4;

export const SFX_RULES = {
  licence: /^(CC0 1\.0|CC BY [34]\.0)$/,
  hosts: ["freesound.org", "kenney.nl", "opengameart.org", "sonniss.com"],
  synthesised: "synthesised",
  totalBytes: 30_000_000,
  idPattern: /^[a-z0-9][a-z0-9-]{0,62}$/,
  seamDb: 0,
};

export const SFX = {
  decodedSeconds: 240,
  lateSeconds: 0.5,
  voiceDuck: 0.55,
  duckSeconds: 0.6,
  bedFloor: 0.02,
  restartGap: 0.35,
  jitter: 0.08,
};

const pick = (base: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${base}-${i + 1}`);

export const STEPS = {
  moves: ["walk"],
  wood: pick("step-wood", 4),
  tile: pick("step-tile", 4),
  carpet: pick("step-carpet", 4),
  robot: pick("robot-step", 4),
  gain: 0.32,
  robotGain: 0.3,
  moving: 0.55,
  planted: 0.12,
  minGap: 0.22,
  maxDt: 0.25,
};

export const SURFACE: Record<"plank" | "tile" | "weave", "wood" | "tile" | "carpet"> = {
  plank: "wood",
  tile: "tile",
  weave: "carpet",
};

export const ROBOT = {
  servos: pick("robot-servo", 4),
  servoGap: [2.5, 6] as [number, number],
  servoGain: 0.22,
  stepServo: 0.18,
};

export const DOORS = {
  open: "door-open",
  close: "door-close",
  gain: 0.4,
  rising: 1e-3,
};

export const CAPSULE_SOUND = { sound: "pneumatic-tube", gain: 0.35 };

const play = (sounds: string | string[], gain: number, layer: string | string[] = []) => ({ sounds: typeof sounds === "string" ? [sounds] : sounds, layer: typeof layer === "string" ? [layer] : layer, gain });

export const GAME_SOUNDS = {
  dart: play("dart-thunk", 0.42),
  paddle: play("pingpong-hit", 0.36),
  bounce: play("pingpong-bounce", 0.3),
  kick: play("foosball-knock", 0.36, "foosball-spin"),
  flipper: play(["pinball-flipper-1", "pinball-flipper-2"], 0.3),
  bumper: play("pinball-bumper", 0.3),
  strike: play(["pool-strike-1", "pool-strike-2"], 0.4),
  clack: play("pool-clack", 0.34),
  button: play(["arcade-button-1", "arcade-button-2"], 0.26),
  tennis: { step: 0.005, clear: 0.04, tail: 1.2 },
  pool: { step: 1 / 120, span: 6, moved: 0.001 },
  dedupe: 4000,
  cache: 64,
};

export const ITEM_BEDS: Record<string, { sound: string; gain: number }> = {
  aquarium: { sound: "aquarium-loop", gain: 0.22 },
  water_wall: { sound: "fountain-loop", gain: 0.3 },
  fridge: { sound: "fridge-hum", gain: 0.12 },
};

export const HOUSE_HUM = { sound: "house-hum", gain: 0.1 };

export const ROOM_TONES: Record<string, { sound: string; gain: number }> = {
  salon: { sound: "tone-quiet", gain: 0.16 },
  yatak: { sound: "tone-quiet", gain: 0.12 },
  banyo: { sound: "bath-fan", gain: 0.14 },
  spor: { sound: "tone-quiet", gain: 0.14 },
  kutuphane: { sound: "tone-quiet", gain: 0.1 },
  komuta: { sound: "tone-tech", gain: 0.2 },
  atolye: { sound: "tone-workshop", gain: 0.16 },
  robot: { sound: "tone-tech", gain: 0.18 },
  inceleme: { sound: "tone-tech", gain: 0.14 },
  gorusme: { sound: "tone-quiet", gain: 0.12 },
  lab: { sound: "tone-tech", gain: 0.16 },
  muzik: { sound: "tone-quiet", gain: 0.12 },
  oyun: { sound: "tone-quiet", gain: 0.14 },
};

export const ZONE = { fade: 1.5 };

export const OUTDOOR = {
  room: "teras",
  air: { sound: "outdoor-air", gain: 0.22 },
  parts: {
    morning: { sound: "birds-morning", gain: 0.2 },
    noon: { sound: "birds-day", gain: 0.16 },
    evening: { sound: "crickets-evening", gain: 0.16 },
    night: { sound: "crickets-night", gain: 0.18 },
  } as Record<DayPart, { sound: string; gain: number }>,
  fade: 4,
};

const sitSoft = once("cushion-sit", "enter", 1.4, 0.4);
const sitHard = once("chair-sit", "enter", 1.4, 0.35);
const rise = once("cloth", "exit", 0.1, 0.25);
const pages = every(pick("page-turn", 3), [6, 11], 0.35, 3);
const close = once("book-close", "exit", 0.4, 0.35);
const sips = every("sip", [5, 9], 0.3, 2);
const crunch = every("chew-crunch", [5, 9], 0.28, 3);
const soft = every("chew-soft", [5, 9], 0.3, 3);
const clinks = every(pick("cutlery", 3), [2.4, 4.6], 0.3, 0.8);
const keys = bed("keyboard-loop", 0.26);
const beeps = every(pick("console-beep", 3), [4, 9], 0.2, 1.5);
const papers = every("paper", [4, 7], 0.3, 1.2);
const holo = bed("hologram-hum", 0.18, ["enter", "loop", "exit"], 1.2);
const tapPhone = every("button", [1.6, 3.4], 0.14, 0.6);

export const MOVE_CUES: Record<string, Cue[]> = {
  stretch: [once("cloth", "enter", 0.3, 0.25)],
  "sit_brief.bench": [sitHard, rise],
  "sit_brief.sofa": [sitSoft, rise],
  "sit_brief.window_seat": [once("cushion-sit", "enter", 2.4, 0.4), rise],
  eat: [once("food-synth", "enter", 0.6, 0.3), once("chair-sit", "enter", 10.4, 0.3), clinks, soft, once("cutlery-1", "exit", 0.2, 0.3)],
  drink: [once("food-synth", "enter", 0.4, 0.3), sips, once("glass-set", "exit", 0.6, 0.35)],
  sleep: [once("sheets", "enter", 1.6, 0.35), every("sheets", [24, 40], 0.18, 12), once("sheets", "exit", 0.4, 0.35)],
  shower: [bed("shower-loop", 0.5, ["loop"], 0.6)],
  brush: [bed("tap-loop", 0.22, ["loop"], 0.4), bed("toothbrush", 0.3, ["loop"], 0.3)],
  toilet: [once("toilet-flush", "exit", 0.4, 0.4)],
  "exercise.pull_up": [once("cloth", "enter", 0.6, 0.25), every("cloth", [3, 5], 0.18, 1.5)],
  "exercise.weights": [once("weights", "enter", 5, 0.35), every("weights", [2.6, 4.2], 0.3, 1.4), once("weights", "exit", 5, 0.35)],
  "exercise.jump_rope": [bed("jump-rope", 0.32, ["loop"], 0.3)],
  "exercise.punch_bag": [every("punch-bag", [0.7, 1.3], 0.34, 0.3)],
  "exercise.treadmill": [bed("treadmill-loop", 0.36, ["enter", "loop", "exit"], 1.4)],
  cryo_in: [once("cryo-hiss", "enter", 1.6, 0.4)],
  cryo_out: [once("cryo-hiss", "enter", 0.1, 0.4)],
  coffee: [once("espresso", "enter", 0.8, 0.42), once("cup-set", "enter", 4.2, 0.3), sips, once("cup-set", "exit", 1.6, 0.3)],
  snack: [once("fridge-open", "enter", 0.6, 0.35), once("fridge-close", "enter", 3.4, 0.35), once("wrapper", "loop", 0.3, 0.3), crunch],
  fruit: [every("bite", [5, 8], 0.32, 1), crunch],
  lounge: [once("cushion-sit", "enter", 1.8, 0.4), rise],
  spin: [once("chair-sit", "enter", 1.6, 0.35), every("chair-sit", [6, 11], 0.16, 4)],
  puzzle: [every("puzzle", [3, 6], 0.3, 1)],
  music: [once("button", "enter", 1.8, 0.3)],
  plants: [every("spray-bottle", [3, 5], 0.3, 0.8)],
  handheld: [once("cushion-sit", "enter", 2.2, 0.35), every("handheld-game", [2.8, 5], 0.2, 0.6, "handheld-press")],
  read: [once("cushion-sit", "enter", 5.2, 0.35), pages, close],
  "read.bed": [once("sheets", "enter", 4.2, 0.3), pages, close],
  wine: [once("pour-glass", "enter", 4.4, 0.38), sips, once("glass-set", "exit", 6.8, 0.32)],
  wardrobe: [once("wardrobe", "enter", 2.2, 0.38), every("hangers", [3, 5.5], 0.3, 1), every("cloth", [4, 7], 0.22, 2.5), once("wardrobe", "exit", 2, 0.38)],
  aquarium: [every("fish-food", [5, 8], 0.28, 1.5)],
  swing: [bed("swing-creak", 0.24, ["loop"], 0.8)],
  telescope: [every("telescope-motor", [5, 9], 0.26, 1.2)],
  laundry: [once("button", "enter", 1, 0.3), bed("washer-loop", 0.34, ["loop", "exit"], 1.6)],
  chess: [every("chess-piece", [3, 6], 0.32, 1.4)],
  garden: [sitHard, rise],
  window_seat: [once("cushion-sit", "enter", 2.4, 0.4), rise],
  bench: [sitHard, rise],
  console: [beeps, every("button", [2, 4], 0.18, 1)],
  planter: [every("watering-can", [5, 8], 0.32, 1)],
  "nap.sofa": [once("cushion-sit", "enter", 2.6, 0.38), rise],
  "nap.armchair": [once("cushion-sit", "enter", 2.2, 0.38), rise],
  "nap.swivel_chair": [once("chair-sit", "enter", 2.2, 0.34), rise],
  "nap.hanging_chair": [once("cushion-sit", "enter", 2.4, 0.34), rise],
  "nap.window_seat": [once("cushion-sit", "enter", 3.2, 0.38), rise],
  tv: [once("cushion-sit", "enter", 3.4, 0.38), once("remote", "enter", 5.6, 0.3), every("remote", [30, 60], 0.24, 20), rise],
  cigarette: [once("lighter", "enter", 5.4, 0.34)],
  cigar: [once("cushion-sit", "enter", 3, 0.34), once("lighter", "enter", 9.6, 0.34)],
  tea: [bed("kettle-loop", 0.22, ["enter", "loop"], 1.4), once("pour-cup", "enter", 2.6, 0.36), every("spoon-stir", [9, 14], 0.28, 2), sips, once("glass-set", "exit", 4.6, 0.32)],
  turkish_coffee: [bed("simmer-loop", 0.26, ["enter"], 1.2), once("pour-cup", "enter", 9.6, 0.34), sips, once("cup-set", "exit", 5.2, 0.32)],
  ice_cream: [once("fridge-open", "enter", 1.4, 0.3), once("scoop", "enter", 3, 0.36), once("fridge-close", "enter", 5.4, 0.3), every("chew-soft", [7, 12], 0.22, 2.5)],
  video_game: [every("handheld-press", [1.2, 2.6], 0.2, 0.8)],
  arcade: [every("arcade-bleeps", [2.6, 5.5], 0.22, 1.5)],
  agent_wait: [tapPhone],
  agent_stop: [once("button", "loop", 0.4, 0.3)],
  agent_list: [tapPhone],
  agent_status: [tapPhone],
  parent_message: [once(CAPSULE_SOUND.sound, "loop", 0.2, 0.3)],
  agent_message: [once(CAPSULE_SOUND.sound, "loop", 0.2, 0.3)],
  "artifact_create.typewriter": [bed("typewriter-loop", 0.34, ["loop"], 0.25), every("typewriter-bell", [5, 9], 0.3, 3.15)],
  "artifact_str_replace.typewriter": [bed("typewriter-loop", 0.32, ["loop"], 0.25), every("typewriter-bell", [6, 10], 0.28, 3)],
  "artifact_insert.typewriter": [once("paper", "enter", 0.6, 0.3), bed("typewriter-loop", 0.32, ["loop"], 0.25)],
  "artifact_view.typewriter": [papers],
  "artifact_list.typewriter": [papers],
  "artifact_export.typewriter": [once("paper-out", "loop", 0.3, 0.36), papers],
  "artifact_create.whiteboard": [every("marker", [2.6, 4.4], 0.3, 0.4)],
  "artifact_str_replace.whiteboard": [every("marker", [2.6, 4.4], 0.3, 0.4)],
  "artifact_view.whiteboard": [every("marker", [6, 10], 0.18, 3)],
  "artifact_insert.whiteboard": [every("magnet", [3, 6], 0.3, 0.6), papers],
  "artifact_list.whiteboard": [papers],
  "artifact_export.whiteboard": [every("button", [3, 6], 0.24, 0.8)],
  draw: [bed("pencil", 0.28, ["loop"], 0.4)],
  compose: [every("synth-keys", [4.5, 8], 0.26, 0.6)],
  engram_contact: [holo, every("stone", [4, 7], 0.3, 1)],
  external_mcp: [bed("plasma-hum", 0.28, ["enter", "loop", "exit"], 1.6), beeps],
  robot_dock_out: [once("robot-undock", "loop", 0, 0.38)],
  robot_dock_in: [once("robot-dock", "loop", 1.8, 0.38)],
  robot_lift_up: [once("robot-lift", "loop", 0, 0.34)],
  robot_lift_down: [once("robot-lift", "loop", 0, 0.34)],
};

export const FOOD = {
  families: ["snack", "fruit"],
  crunch: [
    "potato_chips", "tortilla_chips", "popcorn", "crackers", "pretzels", "rice_cakes", "peanuts", "almonds", "walnuts", "cashews", "pistachios", "hazelnuts", "mixed_nuts",
    "sunflower_seeds", "pumpkin_seeds", "roasted_chickpeas", "pickles", "seaweed_snacks", "carrot_sticks", "cucumber_slices", "celery_peanut_butter", "onion_rings", "wafer",
    "biscuits", "chocolate_chip_cookie", "oat_cookie", "gingerbread", "churros", "hard_candy", "granola_bar", "banana_chips", "apple_chips", "apple", "pear", "watermelon", "coconut",
  ],
  soft: [
    "edamame", "olives", "cheese_cubes", "string_cheese", "beef_jerky", "mozzarella_sticks", "boiled_egg", "chocolate", "dark_chocolate", "chocolate_bar", "macarons", "muffin", "cupcake",
    "mochi", "marshmallows", "gummy_bears", "lollipop", "caramels", "turkish_delight", "cotton_candy", "pudding", "jelly", "yogurt", "frozen_yogurt", "ice_pop", "protein_bar",
    "energy_balls", "raisins", "dried_apricots", "dates", "dried_figs", "banana", "orange", "mandarin", "grapes", "strawberries", "blueberries", "raspberries", "cherries", "peach",
    "apricot", "plum", "kiwi", "pineapple", "mango", "melon", "pomegranate", "fig", "papaya", "passion_fruit", "dragon_fruit", "lychee", "grapefruit",
  ],
  crunchy: [once("bite", "loop", 0.3, 0.3), crunch] as Cue[],
  softly: [soft] as Cue[],
};

export const ITEM_CUES: Record<string, Cue[]> = {
  orb_cabinet: [holo, beeps],
  orb_bench: [holo, beeps],
  hologram: [holo, beeps],
  scan_cabin: [once("scanner", "loop", 0.2, 0.36), every("scanner", [6, 10], 0.3, 6)],
  light_table: [papers],
  magnet_board: [every("magnet", [3, 6], 0.3, 0.8)],
  mail_tube: [once("pneumatic-tube", "loop", 0.2, 0.36), papers],
  microfilm: [every("film-reel", [4, 7], 0.3, 0.6)],
  editing_desk: [every("button", [1.6, 3.2], 0.2, 0.4), beeps],
  dna_helix: [holo, beeps],
  drawing_table: [papers],
  synthesizer: [every("synth-keys", [5, 9], 0.22, 1.2), every("button", [2.5, 4.5], 0.16, 0.5)],
  in_place: [tapPhone],
  kanban: [every("paper", [3, 5], 0.3, 0.6)],
  switch_panel: [every("switch-click", [2.5, 4.5], 0.3, 0.5)],
  robot_station: [keys, beeps],
  hacker_station: [keys, beeps],
  obsidian_table: [holo, beeps],
};

export const SILENT = [
  "idle",
  "think",
  "talk",
  "queue",
  "approval",
  "answer_wait",
  "error",
  "denied",
  "stopped",
  "engram_reply",
  "yawn",
  "look_around",
  "hands_in_pockets",
  "stargaze",
  "mirror",
  "planet",
  "gallery",
  "water_wall",
  "showcase",
  "sculpture",
];
