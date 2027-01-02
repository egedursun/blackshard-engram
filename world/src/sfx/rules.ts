import type { DayPart } from "../protocol/DayPart";
import { BUFFET_LINES, buffetCues, orderOfPark } from "../anim/kits/park/buffet-plan";

export type When = "enter" | "loop" | "exit";

export type Once = { kind: "once"; sounds: string[]; when: When; at: number; gain: number; layer: string[] };

export type Every = { kind: "every"; sounds: string[]; gap: [number, number]; first: number; gain: number; layer: string[] };

export type Bed = { kind: "bed"; sound: string; when: When[]; gain: number; fade: number; start: number };

export type Beats = { kind: "beats"; sounds: string[]; times: number[]; len: number; gain: number; layer: string[]; span: number };

export type Cue = Once | Every | Bed | Beats;

const list = (s: string | string[]): string[] => (typeof s === "string" ? [s] : s);

export const once = (sounds: string | string[], when: When, at: number, gain: number, layer: string | string[] = []): Once => ({ kind: "once", sounds: list(sounds), when, at, gain, layer: list(layer) });

export const every = (sounds: string | string[], gap: [number, number], gain: number, first = gap[0] / 2, layer: string | string[] = []): Every => ({ kind: "every", sounds: list(sounds), gap, first, gain, layer: list(layer) });

export const bed = (sound: string, gain: number, when: When[] = ["loop"], fade = 0.8, start = 0): Bed => ({ kind: "bed", sound, when, gain, fade, start });

export const beats = (sounds: string | string[], len: number, times: number[], gain: number, layer: string | string[] = [], span = 0): Beats => ({ kind: "beats", sounds: list(sounds), times, len, gain, layer: list(layer), span });

export const SFX_ROUTE = "/sfx/";

export const SFX_TRIM_MAX = 4;

export const SFX_RULES = {
  licence: /^(CC0 1\.0|CC BY [34]\.0)$/,
  hosts: ["freesound.org", "kenney.nl", "opengameart.org", "sonniss.com", "github.com"],
  synthesised: "synthesised",
  totalBytes: 30_000_000,
  idPattern: /^[a-z0-9][a-z0-9-]{0,62}$/,
  seamDb: 0,
};

export const SFX = {
  decodedSeconds: 600,
  lateSeconds: 0.5,
  warmWait: 2,
  warmGap: 0.05,
  voiceDuck: 0.55,
  duckSeconds: 0.6,
  bedFloor: 0.02,
  restartGap: 0.35,
  jitter: 0.08,
  release: 0.12,
  spanFade: 0.15,
  loopReach: 10,
};

const pick = (base: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${base}-${i + 1}`);

export const STEPS = {
  // Moves whose sound is their footsteps (the director hears every planted foot, on the floor's surface): the park's
  // walking lap and run, the gallery's steps in to a label and back and its slow walk round a sculpture.
  moves: ["walk", "park_walk", "exercise.park_run", "galeri_view_artwork", "galeri_view_own_drawing", "galeri_view_sculpture"],
  wood: pick("step-wood", 4),
  tile: pick("step-tile", 4),
  carpet: pick("step-carpet", 4),
  // The beach's sand takes the soft, muffled carpet steps (the house has no sand step; a footfall in dry sand is a
  // soft thud with no click), and a foot in the pool's or the lagoon's water the splash of a bare foot stepping in.
  sand: pick("step-carpet", 4),
  water: ["water-step"],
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

export const MOPS = {
  hum: { sound: "computer-hum", gain: 0.08, rate: 1.45, reach: 7, fade: 0.5, quiet: 0.4 },
  chime: { sounds: ["console-beep-2"], gain: 0.16 },
  undock: { sounds: ["console-beep-1"], gain: 0.12 },
  scan: { sounds: ["console-beep-3"], gain: 0.14 },
  silent: ["wait", "docked"] as const,
  category: "robots" as const,
};

export const DOORS = {
  open: "door-open",
  close: "door-close",
  gain: 0.4,
  rising: 1e-3,
};

// The station airlock: the house's door sounds, and a short pressure hiss as each glass door seals or opens.
export const AIRLOCK = {
  open: "door-open",
  close: "door-close",
  hiss: "cryo-hiss",
  gain: 0.4,
  hissGain: 0.18,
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
  stone: play("go-stone", 0.32),
  // Never have I ever at the bar counter (anim/kits/bar/never.ts): the engram's shot poured, the bottle put back, the
  // shot knocked back and the empty glass set down; each of the owner's glasses landing upside down.
  pong: {
    rim: play("pingpong-bounce", 0.24),
    bounce: play("pingpong-bounce", 0.3),
    floor: play("pingpong-bounce", 0.16),
    splash: play("water-step", 0.24),
    // The engram's ball pinched out of its rinse cup.
    dip: play("water-step", 0.1),
    gulp: play("sip", 0.3),
    set: play("cup-set", 0.28),
    lift: play("cup-set", 0.18),
    glide: play("cup-set", 0.14),
  },
  never: { gulp: play("sip", 0.34), set: play("glass-set", 0.34), pour: play("pour-glass", 0.3), bottle: play("glass-set", 0.22), flip: play("glass-set", 0.3) },
  tennis: { step: 0.005, clear: 0.04, tail: 1.2 },
  pool: { step: 1 / 120, span: 6, moved: 0.001 },
  dedupe: 4000,
  cache: 64,
};

export const ITEM_BEDS: Record<string, { sound: string; gain: number; reach: number }> = {
  aquarium: { sound: "aquarium-loop", gain: 0.22, reach: 6 },
  water_wall: { sound: "fountain-loop", gain: 0.3, reach: 7 },
  fridge: { sound: "fridge-hum", gain: 0.12, reach: 4 },
  oxygen_scrubber: { sound: "scrubber-hum", gain: 0.2, reach: 6 },
  swimming_pool: { sound: "pool-lap", gain: 0.2, reach: 7 },
  water_recycler: { sound: "pump-loop", gain: 0.16, reach: 5 },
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
  sera: { sound: "fountain-loop", gain: 0.08 },
  makine: { sound: "tone-tech", gain: 0.12 },
  spa: { sound: "tone-quiet", gain: 0.1 },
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
  reach: 12,
};

const sitSoft = once("cushion-sit", "enter", 1.4, 0.4);
const sitHard = once("chair-sit", "enter", 1.4, 0.35);
const rise = once("cloth", "exit", 0.1, 0.25);

const CINEMA_WATCH = [once("cushion-sit", "enter", 8.6, 0.32), bed("hologram-hum", 0.07, ["loop"], 2.0), every("film-reel", [8, 14], 0.06, 4), once("cloth", "exit", 0.3, 0.22)];

const score = (sounds: string[], gap: [number, number], gain: number) => every(sounds, gap, gain, gap[0]);

export const CINEMA_CHANNEL = "cinema";

export const CINEMA_SCORE: Record<string, Cue[]> = {
  action: [bed("plasma-hum", 0.04, ["loop"], 2.5), score(["piano-48"], [4, 7], 0.04)],
  comedy: [score(["flute-72", "flute-81"], [4, 7], 0.04)],
  drama: [score(["piano-48", "piano-60"], [5, 9], 0.045)],
  sci_fi: [bed("plasma-hum", 0.045, ["loop"], 2.5), score(["synth-keys"], [7, 11], 0.035)],
  fantasy: [score(["harp-60", "harp-72"], [4, 7], 0.045)],
  horror: [bed("crickets-night", 0.045, ["loop"], 2.5), score(["violin-60"], [9, 14], 0.03)],
  thriller: [bed("tone-tech", 0.05, ["loop"], 2.5), score(["piano-48"], [6, 10], 0.035)],
  crime: [score(["piano-48", "guitar-48"], [6, 9], 0.04)],
  romance: [score(["piano-72", "violin-76"], [5, 8], 0.04)],
  animation: [score(["flute-81", "harp-72"], [3, 5], 0.04)],
  western: [bed("outdoor-air", 0.04, ["loop"], 2.5), score(["guitar-48", "guitar-60", "guitar-64"], [4, 7], 0.045)],
  musical: [score(["piano-60", "piano-72", "piano-84"], [1.5, 3], 0.04)],
  period: [score(["harp-48", "violin-69"], [5, 8], 0.04)],
  nature: [bed("birds-day", 0.05, ["loop"], 2.5)],
  ocean: [bed("aquarium-loop", 0.05, ["loop"], 2.5)],
  space: [bed("plasma-hum", 0.05, ["loop"], 2.5), score(["synth-keys"], [8, 12], 0.035)],
  history: [score(["violin-60", "harp-48"], [6, 10], 0.04)],
  science: [score(["synth-keys"], [6, 10], 0.04), score(["console-beep-1"], [8, 14], 0.02)],
  travel: [bed("outdoor-air", 0.05, ["loop"], 2.5), score(["guitar-60"], [6, 9], 0.035)],
};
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
const deskSit = once("chair-sit", "enter", 1.9, 0.3);
// The tablet outside (anim/kits/tablet.ts): a soft rustle as it comes out and goes away, light taps on its screen and
// now and then a swipe, all quiet and at the engram, fading with the distance as every cue does.
const tabletOut = once("cloth", "enter", 0.15, 0.12);
const tabletTaps = every("button", [1.4, 3.2], 0.11, 1.0);
const tabletSwipe = every("cloth-wipe", [5, 9], 0.05, 3.4);
const tabletAway = once("cloth", "exit", 0.2, 0.12);
const TABLET: Cue[] = [tabletOut, tabletTaps, tabletSwipe, tabletAway];
const toolOut = once("cup-set", "enter", 1.3, 0.16);
const toolBack = once("cup-set", "exit", 2.7, 0.16);

// The park buffet's picnic and thermos (anim/kits/park/buffet-plan.ts buffetCues): the basket's creak or the flask
// taken off the counter, the house meal's cutlery and chewing or the sips and the re-pours on the bench, the meal and
// the cup put away; the robot's work and the moments that move with the way's length are the buffet's layer
// (anim/kits/park/buffet-sound.ts).
function buffetMoveCues(id: string): Cue[] {
  const o = orderOfPark(id)!;
  const c = buffetCues(o);
  return [...c.enter.map((x) => once(x.sound, "enter", x.at, x.gain)), ...c.loop.at.map((x) => beats(x.sound, c.loop.len, [x.at], x.gain)), ...c.exit.map((x) => once(x.sound, "exit", x.at, x.gain))];
}

export const BUFFET_CUES: Record<string, Cue[]> = Object.fromEntries(BUFFET_LINES.map((l) => [l.id, buffetMoveCues(l.id)]));

export const MOVE_CUES: Record<string, Cue[]> = {
  ...BUFFET_CUES,
  tablet: TABLET,
  // A board game on the tablet at a station seat: the seat's own sitting down and getting up, and the tablet's taps.
  ...Object.fromEntries(["park_bench", "galeri_bench", "galeri_pool_seat", "plaj_sunset_bench"].map((s) => [`tablet_seat.${s}`, [sitHard, tabletTaps, tabletSwipe, rise]])),
  ...Object.fromEntries(["kamp_chair", "cafe_table", "restoran_table", "bar_stool"].map((s) => [`tablet_seat.${s}`, [deskSit, tabletTaps, tabletSwipe]])),
  // The gallery (station/galeri/sound.ts has its pool water, its hall's hush and its doors): the hall bench's leather
  // cushion taking the weight and the rise; the pool's teak seat on stone as a hard seat.
  galeri_sit_bench: [sitSoft, rise],
  galeri_sit_pool: [sitHard, rise],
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
  // The park's fitness corner: the house bar's cues on the park bar; a grip and a rustle on the parallel bars and the
  // stretching rails, their steps heard by the footstep layer (STEPS).
  "exercise.park_pull_up": [once("cloth", "enter", 0.6, 0.25), every("cloth", [3, 5], 0.18, 1.5)],
  "exercise.park_dips": [once("cloth", "enter", 1.75, 0.25), every("cloth", [2.4, 4], 0.18, 1.2), once("cloth", "exit", 1.3, 0.22)],
  "exercise.park_stretch": [every("cloth", [5, 8], 0.16, 2.5)],
  // The park's calm pastimes off a trip (the trips are sfx/park.ts): the bench as the house bench, a rustle getting
  // down onto the grass or the jetty's planks and up again, and the headphones' cloth as they come out of the pocket,
  // go over the head and back. The headphones play nothing into the world, and the lying, the looking at the water and
  // the listening are quiet under the park's birds.
  park_bench: [sitHard, rise],
  park_lawn: [once("cloth", "enter", 3.6, 0.24), once("cloth", "enter", 5.6, 0.2), once("cloth", "loop", 3.2, 0.12), once("cloth", "exit", 0.3, 0.22), once("cloth", "exit", 3.2, 0.24)],
  "park_listen_music.park_bench": [sitHard, once("cloth", "enter", 3.3, 0.16), once("cloth", "enter", 5.1, 0.2), once("cloth", "exit", 0.8, 0.2), once("cloth", "exit", 2.4, 0.16), once("cloth", "exit", 3.3, 0.24)],
  "park_listen_music.park_lawn": [once("cloth", "enter", 2.8, 0.24), once("cloth", "enter", 4.3, 0.16), once("cloth", "enter", 6.1, 0.2), once("cloth", "exit", 0.7, 0.2), once("cloth", "exit", 2.3, 0.16), once("cloth", "exit", 3.6, 0.24)],
  park_pond: [once("cloth", "enter", 5.0, 0.24), once("cloth", "enter", 6.8, 0.18), once("cloth", "exit", 0.4, 0.18), once("cloth", "exit", 2.4, 0.24)],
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
  listen_music: [once("button", "enter", 1.8, 0.3)],
  plants: [every("spray-bottle", [3, 5], 0.3, 0.8)],
  handheld: [once("cushion-sit", "enter", 2.2, 0.35), every("handheld-game", [2.8, 5], 0.2, 0.6, "handheld-press")],
  read: [once("cushion-sit", "enter", 5.2, 0.35), pages, close],
  "read.bed": [once("sheets", "enter", 4.2, 0.3), pages, close],
  dance: [every("cloth", [6, 11], 0.12, 3)],
  dance_practice: [once("cloth", "enter", 0.9, 0.18), every("cloth", [7, 12], 0.1, 4)],
  "dance.robot": [once("cushion-sit", "enter", 2.2, 0.3), once("cloth", "exit", 0.2, 0.22)],
  "listen_music.jukebox": [once("button", "enter", 0.8, 0.28), once("button", "enter", 1.1, 0.28)],
  "listen_music.record_shelf": [once("paper", "enter", 1.0, 0.3), once("button", "enter", 3.55, 0.3), once("cushion-sit", "enter", 7.25, 0.35), rise, once("paper", "exit", 5.0, 0.3)],
  wine: [once("pour-glass", "enter", 4.4, 0.38), sips, once("glass-set", "exit", 6.8, 0.32)],
  wardrobe: [once("wardrobe", "enter", 0.83, 0.38), once("wardrobe", "exit", 1.74, 0.38)],
  "wardrobe.cabin": [once("wardrobe", "enter", 0.83, 0.38), once("wardrobe", "exit", 1.74, 0.38)],
  aquarium: [every("fish-food", [5, 8], 0.28, 1.5)],
  swing: [bed("swing-creak", 0.24, ["loop"], 0.8)],
  telescope: [every("telescope-motor", [5, 9], 0.26, 1.2)],
  chess: [every("chess-piece", [3, 6], 0.32, 1.4)],
  garden: [sitHard, rise],
  window_seat: [once("cushion-sit", "enter", 2.4, 0.4), rise],
  bench: [sitHard, rise],
  console: [beeps, every("button", [2, 4], 0.18, 1)],
  planter: [every("watering-can", [5, 8], 0.32, 1)],
  gauges: [beats("button", 9, [3.65, 4.45], 0.2), beats("switch-click", 9, [7.9], 0.2), beats("console-beep-2", 9, [5.6], 0.14)],
  "nap.sofa": [once("cushion-sit", "enter", 2.6, 0.38), rise],
  "nap.armchair": [once("cushion-sit", "enter", 2.2, 0.38), rise],
  "nap.swivel_chair": [once("chair-sit", "enter", 2.2, 0.34), rise],
  "nap.hanging_chair": [once("cushion-sit", "enter", 2.4, 0.34), rise],
  "nap.window_seat": [once("cushion-sit", "enter", 3.2, 0.38), rise],
  tv: [once("cushion-sit", "enter", 3.4, 0.38), once("remote", "enter", 5.6, 0.3), every("remote", [30, 60], 0.24, 20), rise],
  cigarette: [once("lighter", "enter", 5.4, 0.34)],
  cigar: [once("cushion-sit", "enter", 3, 0.34), once("lighter", "enter", 9.6, 0.34)],
  tea: [bed("kettle-loop", 0.22, ["enter", "loop"], 1.4), once("pour-cup", "enter", 2.6, 0.36), every("spoon-stir", [9, 14], 0.28, 2), sips, once("glass-set", "exit", 4.6, 0.32)],
  // The sand stove's Turkish coffee (anim/kits/terrace/coffee.ts): the simmer while it brews in the sand, the pour as
  // the cezve tips over the cup (COFFEE_T.prepMarks[5]), a sip each loop, the cup onto its saucer on the counter.
  turkish_coffee: [bed("simmer-loop", 0.26, ["enter"], 1.2), once("pour-cup", "enter", 4.6, 0.34), sips, once("cup-set", "exit", 5.9, 0.32)],
  ice_cream: [once("fridge-open", "enter", 1.4, 0.3), once("scoop", "enter", 3, 0.36), once("fridge-close", "enter", 5.4, 0.3), every("chew-soft", [7, 12], 0.22, 2.5)],
  video_game: [every("handheld-press", [1.2, 2.6], 0.2, 0.8)],
  film: CINEMA_WATCH,
  series: CINEMA_WATCH,
  documentary: CINEMA_WATCH,
  "cinema.robot": [once("cushion-sit", "enter", 8.6, 0.22)],
  karaoke: [once("button", "enter", 5.15, 0.16), once("button", "enter", 5.6, 0.16)],
  "karaoke.robot": [once("cushion-sit", "enter", 3.9, 0.2)],
  swim: [once("water-step", "enter", 1.9, 0.3), once("water-step", "enter", 2.9, 0.32), once("water-step", "enter", 3.9, 0.34), once("water-step", "enter", 4.9, 0.36), once("water-step", "enter", 5.9, 0.3), once("swim-stroke-1", "enter", 7.6, 0.36), beats(["swim-stroke-1", "swim-stroke-2"], 24.4, [0.7, 3.1, 5.5, 7.9, 12.9, 15.3, 17.7, 20.1], 0.34), beats("water-step", 24.4, [10.2, 12.0, 22.4, 24.0], 0.3)],
  poolside: [once("cushion-sit", "enter", 2.0, 0.3), once("cloth", "enter", 3.6, 0.2), once("cloth", "exit", 1.2, 0.2)],
  // The beach (anim/kits/plaj). Swimming a lane: a splash at every step down into the water and out of it, a stroke
  // every 2.4 s up and down the lane, a splash at each turn where the feet touch down; the swim back in the exit
  // strokes at the same cadence for the part it always swims. The rest of a beach move's moments are reused house
  // sounds; the quiet ones are SILENT on purpose: a pail set down or tapped on soft damp sand, a towel folded, a stone
  // leaving the hand on a sidearm throw, and a lounger's cushion as one lies back are below what the camera hears.
  "exercise.plaj_swim": [
    ...[1.55, 2.5, 3.45, 4.4, 5.35, 6.3].map((at, i) => once("water-step", "enter", at, 0.28 + 0.02 * (i % 3))),
    once("swim-stroke-1", "enter", 8.4, 0.34),
    beats(["swim-stroke-1", "swim-stroke-2"], 101.2, [0.7, 3.1, 5.5, 7.9, 10.3, 12.7, 15.1, 17.5, 19.9, 22.3, 24.7, 27.1, 29.5, 31.9, 34.3, 36.7, 39.1, 41.5, 43.9, 46.3, 51.3, 53.7, 56.1, 58.5, 60.9, 63.3, 65.7, 68.1, 70.5, 72.9, 75.3, 77.7, 80.1, 82.5, 84.9, 87.3, 89.7, 92.1, 94.5, 96.9], 0.34),
    beats("water-step", 101.2, [48.6, 50.0, 99.2, 100.6], 0.3),
    ...[0.7, 3.1, 5.5, 7.9, 10.3, 12.7, 15.1, 17.5, 19.9, 22.3, 24.7, 27.1, 29.5, 31.9, 34.3, 36.7, 39.1, 41.5].map((at, i) => once(i % 2 ? "swim-stroke-2" : "swim-stroke-1", "exit", at, 0.34)),
    ...[57.0, 57.95, 58.9, 59.85, 60.8].map((at) => once("water-step", "exit", at, 0.3)),
  ],
  plaj_sunbathe: [once("cushion-sit", "enter", 2.0, 0.3), once("cloth", "enter", 3.6, 0.2), once("cloth", "exit", 1.2, 0.2)],
  "read.plaj_lounger": [once("cushion-sit", "enter", 25.0, 0.3), beats(["page-turn-1", "page-turn-2", "page-turn-3"], 9, [2.9, 7.1], 0.26), once("book-close", "exit", 27.6, 0.24)],
  // The towel: taken off the shelf, laid down, each fold falling open, the head end rolled, sat on and lain on, and
  // put back on the shelf at the exit's fixed put (its walk budget plus the leave). Sitting up and folding it up again
  // are SILENT: the exit lingers at the towel for what its walk back leaves of the budget, which differs at every towel
  // place, so no fixed exit time lands on them; body and hands on a soft towel on sand make no sound worth a cue.
  plaj_towel: [once("cloth", "enter", 1.3, 0.22), ...[17.9, 19.5, 21.15, 25.55, 32.6].map((at) => once("cloth", "enter", at, 0.26)), once("sheets", "enter", 40.5, 0.2), once("sheets", "enter", 42.6, 0.22), once("cloth", "exit", 45.9, 0.22)],
  plaj_sandcastle: [beats("scoop", 13, [0.57, 2.47, 4.37], 0.26)],
  plaj_sunset: [once("chair-sit", "enter", 2.0, 0.26), once("chair-sit", "exit", 2.2, 0.2)],
  plaj_skip: [beats("stone", 7.2, [1.3], 0.3), beats("water-step", 7.2, [4.05], 0.3), beats("water-step", 7.2, [4.35], 0.24), beats("water-step", 7.2, [4.61], 0.19), beats("water-step", 7.2, [4.83], 0.15), beats("water-step", 7.2, [5.01, 5.2], 0.11)],
  sauna: [once("chair-sit", "enter", 5.4, 0.28), once("sauna-hiss", "loop", 11.3, 0.4), once("cloth", "exit", 0.4, 0.2)],
  steam_room: [once("chair-sit", "enter", 4.2, 0.26), bed("steam-hiss", 0.16, ["loop"], 1.6), once("cloth", "exit", 0.4, 0.2)],
  jacuzzi: [once("water-step", "enter", 3.0, 0.34), once("water-step", "enter", 4.0, 0.3), bed("jacuzzi-bubbles", 0.26, ["loop"], 1.4), once("water-step", "exit", 3.4, 0.3), once("water-step", "exit", 4.4, 0.32)],
  massage: [once("cushion-sit", "enter", 4.2, 0.26), every("massage-rub", [2.4, 3.6], 0.2, 1.2), once("cloth", "exit", 0.6, 0.2)],
  "massage.chair": [once("cushion-sit", "enter", 2.3, 0.3), once("cloth", "exit", 0.4, 0.2)],
  popcorn: [once("door-open", "enter", 0.85, 0.12), bed("popcorn-loop", 0.26, ["enter", "loop"], 0.6), once("scoop", "enter", 1.7, 0.3), once("door-close", "enter", 3.4, 0.12), once("chew-crunch", "loop", 1.45, 0.3)],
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
  knitting: [deskSit, every("knitting", [2.2, 4.2], 0.2, 1), rise],
  sewing: [deskSit, every("cloth", [4, 7], 0.2, 1.5), rise],
  jewellery: [deskSit, every("nail-clip", [5, 9], 0.14, 2), every("checker-place", [6, 11], 0.12, 4), rise],
  calligraphy: [deskSit, every("makeup-brush", [3, 5], 0.18, 1), every("paper", [12, 18], 0.16, 6), rise],
  origami: [deskSit, every(["paper", "paper-out"], [2.6, 4.6], 0.2, 0.8), rise],
  pottery: [once("chair-sit", "enter", 2.6, 0.3), bed("pottery-wheel-loop", 0.18, ["loop"], 1.2), every("sponge-scrub", [10, 16], 0.12, 7), rise],
  scale_model: [deskSit, every("checker-place", [3, 6], 0.16, 1.2), every("polish-bottle", [14, 22], 0.12, 7), rise],
  wood_carving: [deskSit, every("whittle", [1.8, 3.4], 0.2, 0.8), rise],
  painting: [every("makeup-brush", [2, 4], 0.18, 0.8)],
  run_model_train: [bed("toy-train-loop", 0.16, ["loop"], 1), every("switch-click", [20, 30], 0.18, 2)],
  jigsaw: [deskSit, every("checker-place", [2.6, 5], 0.18, 1), every("puzzle", [10, 15], 0.14, 4), rise],
  block_building: [deskSit, every("chess-piece", [2.2, 4.4], 0.18, 1), rise],
  juggling: [every("ball-catch", [0.3, 0.36], 0.12, 0.5)],
  meditation: [once("cushion-sit", "enter", 1.6, 0.3), once("singing-bowl", "loop", 0.4, 0.16), rise],
  water_plants: [toolOut, beats("watering-can", 9, [1.3, 4.1], 0.3), toolBack],
  prune: [toolOut, beats("nail-clip", 10.2, [1.08, 1.48, 1.88, 2.28, 4.48, 4.88, 5.28, 5.68, 7.88, 8.28, 8.68, 9.08], 0.26), toolBack],
  sow: [toolOut, beats("scoop", 10.2, [0.5, 3.9, 7.3], 0.22), beats("paper", 10.2, [1.6, 5.0, 8.4], 0.14), toolBack],
  repot: [toolOut, beats("scoop", 10.2, [0.3, 2.9, 5.5], 0.22), beats("cloth", 10.2, [7.9, 8.5], 0.16), toolBack],
  harvest: [toolOut, beats("cloth", 9, [1.1, 4.1, 7.1], 0.14), beats("checker-place", 9, [2.35, 5.35, 8.35], 0.18), toolBack],
  pick_flowers: [toolOut, beats("nail-clip", 10.5, [1.15, 4.15, 7.15], 0.28), beats("paper", 10.5, [1.6, 4.6, 7.6], 0.1), toolBack],
};

export const FOOD = {
  families: ["snack", "fruit"],
  crunch: [
    "potato_chips", "tortilla_chips", "popcorn", "crackers", "pretzels", "rice_cakes", "peanuts", "almonds", "walnuts", "cashews", "pistachios", "hazelnuts", "mixed_nuts",
    "sunflower_seeds", "pumpkin_seeds", "roasted_chickpeas", "pickles", "seaweed_snacks", "carrot_sticks", "cucumber_slices", "celery_peanut_butter", "onion_rings", "wafer",
    "biscuits", "chocolate_chip_cookie", "oat_cookie", "gingerbread", "churros", "hard_candy", "granola_bar", "banana_chips", "apple_chips", "apple", "pear", "watermelon", "coconut",
    "greenhouse_pepper", "greenhouse_lettuce",
  ],
  soft: [
    "edamame", "olives", "cheese_cubes", "string_cheese", "beef_jerky", "mozzarella_sticks", "boiled_egg", "chocolate", "dark_chocolate", "chocolate_bar", "macarons", "muffin", "cupcake",
    "mochi", "marshmallows", "gummy_bears", "lollipop", "caramels", "turkish_delight", "cotton_candy", "pudding", "jelly", "yogurt", "frozen_yogurt", "ice_pop", "protein_bar",
    "energy_balls", "raisins", "dried_apricots", "dates", "dried_figs", "banana", "orange", "mandarin", "grapes", "strawberries", "blueberries", "raspberries", "cherries", "peach",
    "apricot", "plum", "kiwi", "pineapple", "mango", "melon", "pomegranate", "fig", "papaya", "passion_fruit", "dragon_fruit", "lychee", "grapefruit",
    "greenhouse_tomato", "greenhouse_strawberry", "greenhouse_mint", "greenhouse_basil", "greenhouse_lemon",
  ],
  crunchy: [once("bite", "loop", 0.3, 0.3), crunch] as Cue[],
  softly: [soft] as Cue[],
};

export type Ahead = { enter: number; loop: number; exit: number; cues: Cue[] };

const sit = once("chair-sit", "enter", 1.2, 0.3);

export const AHEAD: Record<string, Ahead> = {
  face_wash: { enter: 2.8, loop: 6, exit: 2.6, cues: [] },
  shave: {
    enter: 7.8,
    loop: 7,
    exit: 3.7,
    cues: [once("foam-can", "enter", 0.7, 0.32), beats("razor", 7, [0.05, 1.45, 3.95, 5.35], 0.3)],
  },
  beard_trim: { enter: 3.6, loop: 6, exit: 3.5, cues: [bed("trimmer", 0.28, ["loop"], 0.25)] },
  hair_comb: { enter: 3, loop: 5, exit: 3.1, cues: [beats("comb", 5, [0.05, 1.5, 2.85], 0.3)] },
  hair_dry: { enter: 3.6, loop: 6, exit: 3.5, cues: [bed("hair-dryer", 0.3, ["loop"], 0.4)] },
  face_mask: { enter: 5, loop: 7, exit: 4, cues: [once("jar-open", "enter", 1.6, 0.3), every("cream-rub", [1.8, 2.6], 0.22, 0.4), once("jar-close", "exit", 1.4, 0.3)] },
  cream: { enter: 4.6, loop: 6, exit: 3.8, cues: [once("jar-open", "enter", 1.47, 0.3), every("cream-rub", [1.8, 2.6], 0.22, 0.4), once("jar-close", "exit", 1.3, 0.3)] },
  makeup: { enter: 6.4, loop: 8, exit: 5.6, cues: [sit, beats("makeup-brush", 8, [1.1, 2.8, 4.1], 0.24)] },
  nail_clip: { enter: 5.4, loop: 6, exit: 4.8, cues: [sit, beats("nail-clip", 6, [0.58, 1.58, 2.58, 3.58, 4.58], 0.3)] },
  nail_polish: { enter: 6.8, loop: 8, exit: 5.2, cues: [sit, once("polish-bottle", "enter", 4.5, 0.26), beats("polish-bottle", 8, [2.2, 4.25], 0.14), once("polish-bottle", "exit", 1.25, 0.26)] },
  perfume: { enter: 5.4, loop: 6, exit: 4.8, cues: [sit, beats("perfume-spray", 6, [0.66, 1.86, 3.04], 0.3)] },
  board_game: { enter: 4.4, loop: 4, exit: 2.6, cues: [beats("chess-piece", 4, [1.6], 0.3)] },
};

export const DRESSING_SOUNDS = {
  take: { sounds: ["hangers"], gain: 0.3 },
  hang: { sounds: ["hangers"], gain: 0.26 },
  swap: { sounds: ["cloth"], gain: 0.26 },
  comb: { sounds: ["comb"], gain: 0.28 },
  lead: 0.15,
  worn: ["over", "arms", "legs", "feet"],
  railed: ["over", "arms", "legs", "feet"],
  combed: ["hair"],
  rustled: ["wear_hat", "wear_beanie", "wear_cap", "wear_scarf", "wear_tie", "wear_backpack", "wear_headphones"],
  browse: { take: [0.05, 1.6], hang: [4.95], swap: [2.3] },
};

export const FLOWS: Record<string, { sound: string; gain: number; fade: number }> = {
  face_wash: { sound: "tap-loop", gain: 0.3, fade: 0.25 },
  shave: { sound: "tap-loop", gain: 0.24, fade: 0.2 },
};

export const BAR_TAGS: Record<string, { sounds: string[]; gain: number; span: boolean }> = {
  pour: { sounds: ["pour-glass"], gain: 0.32, span: false },
  fill: { sounds: ["pour-fizzy"], gain: 0.32, span: false },
  ice: { sounds: ["ice-glass"], gain: 0.34, span: false },
  pull: { sounds: ["tap-pull"], gain: 0.3, span: false },
  release: { sounds: ["tap-pull"], gain: 0.24, span: false },
  open: { sounds: ["beer-cap"], gain: 0.32, span: false },
  twist: { sounds: ["cork-twist"], gain: 0.28, span: false },
  pop: { sounds: ["cork-pop"], gain: 0.34, span: false },
  shake: { sounds: ["shaker"], gain: 0.32, span: true },
  stir: { sounds: ["ice-stir"], gain: 0.26, span: true },
  muddle: { sounds: ["muddle"], gain: 0.3, span: false },
  blend: { sounds: ["blender"], gain: 0.3, span: true },
};

export const BAR = { prefix: "bar.", sip: { sounds: ["sip"], gain: 0.3 }, put: { sounds: ["glass-set"], gain: 0.32, at: 1.2 }, quiet: ["garnish", "salt"] };

export type TagCue = { sounds: string[]; gain: number; span: boolean; cut?: boolean; end?: boolean };

export const BEVERAGE_TAGS: Record<string, TagCue> = {
  dispense: { sounds: ["food-synth"], gain: 0.26, span: false },
  "hot.dispense": { sounds: ["cup-set"], gain: 0.28, span: false },
  tap: { sounds: ["pour-glass"], gain: 0.3, span: false, cut: true },
  pour: { sounds: ["pour-glass"], gain: 0.3, span: false, cut: true },
  "fizzy.pour": { sounds: ["pour-fizzy"], gain: 0.3, span: false, cut: true },
  "hot.pour": { sounds: ["pour-cup"], gain: 0.3, span: false, cut: true },
  water: { sounds: ["pour-cup"], gain: 0.3, span: false, cut: true },
  ice: { sounds: ["ice-glass"], gain: 0.32, span: false, end: true },
  twist: { sounds: ["jar-open"], gain: 0.26, span: false },
  recap: { sounds: ["jar-close"], gain: 0.24, span: false },
  open: { sounds: ["beer-cap"], gain: 0.28, span: false },
  "sport.open": { sounds: ["button"], gain: 0.24, span: false },
  press: { sounds: ["button"], gain: 0.26, span: false },
  blend: { sounds: ["blender"], gain: 0.28, span: true },
  shake: { sounds: ["shaker"], gain: 0.28, span: true },
  shot: { sounds: ["espresso"], gain: 0.34, span: false, cut: true },
  drip: { sounds: ["espresso"], gain: 0.28, span: false, cut: true },
  froth: { sounds: ["iron-steam"], gain: 0.2, span: false, cut: true },
  stir: { sounds: ["spoon-stir"], gain: 0.26, span: false, cut: true },
  whisk: { sounds: ["spoon-stir"], gain: 0.2, span: false, cut: true },
};

export const BEVERAGE = {
  prefixes: ["drink.", "coffee."],
  fizzy: ["mineral_water", "cola", "diet_cola", "gazoz", "orange_soda", "tonic", "ginger_ale", "kombucha"],
  quiet: ["straw", "steep"],
  sip: { sounds: ["sip"], gain: 0.3 },
  put: { cold: { sounds: ["glass-set"], gain: 0.32 }, hot: { sounds: ["cup-set"], gain: 0.3 } },
};

export const VARIANTS: Record<string, string> = { eat: "eat", wine: "wine" };

export const INSTRUMENTS: Record<string, { samples: string[]; gain: number; release: number; strum: number }> = {
  piano: { samples: ["piano-48", "piano-60", "piano-72", "piano-84"], gain: 0.34, release: 0.25, strum: 0 },
  harp: { samples: ["harp-48", "harp-60", "harp-72"], gain: 0.32, release: 0.6, strum: 0 },
  guitar: { samples: ["guitar-48", "guitar-60", "guitar-64"], gain: 0.28, release: 0.2, strum: 0.012 },
  violin: { samples: ["violin-60", "violin-69", "violin-76"], gain: 0.3, release: 0.12, strum: 0 },
  flute: { samples: ["flute-72", "flute-81"], gain: 0.3, release: 0.1, strum: 0 },
};

export const SHIFT_MAX = 6;

export const CHORD = { minorRoots: [2, 4, 9], minor: [0, 3, 7], major: [0, 4, 7], octave: 12 };

export const WATCH = { still: 0.0008, full: 2, span: 0.5, reach: 14, cue: { sounds: ["pool-strike-1", "pool-strike-2"], gain: 0.4 }, clack: { sounds: ["pool-clack"], gain: 0.34 }, dart: { sounds: ["dart-thunk"], gain: 0.42 }, bowlRoll: { sounds: ["bowling-roll"], gain: 0.32 }, bowlStrike: { sounds: ["bowling-strike"], gain: 0.5 }, bowlPins: { sounds: ["bowling-pins"], gain: 0.42 }, bowlSweep: { sounds: ["bowling-sweep"], gain: 0.18 }, arrowNock: { sounds: ["arrow-nock"], gain: 0.22 }, bowDraw: { sounds: ["bow-draw"], gain: 0.3 }, bowRelease: { sounds: ["bow-release"], gain: 0.42 }, arrowHit: { sounds: ["arrow-hit"], gain: 0.4 }, micStand: { sounds: ["mic-stand"], gain: 0.34 }, applause: { sounds: ["applause-small"], gain: 0.42 } };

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
  "massage.robot",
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
  "view_sculpture",
  "yoga",
  "plant_walk",
];
