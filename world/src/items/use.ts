export type UseSide = {
  face: number;
  ahead?: string;
  behind?: string;
  moves?: string[];
  at?: "enter";
};

const FRONT = Math.PI;
const ON = 0;
const SIDE = -Math.PI / 2;

export const USE_FACING = {
  turn: (95 * Math.PI) / 180,
  aim: (95 * Math.PI) / 180,
};

export const USE: Record<string, UseSide | null> = {
  aquarium: { face: FRONT, ahead: "aquarium.glass" },
  armchair: { face: ON, behind: "armchair.back" },
  ashtray_stand: null,
  bed: null,
  bench: { face: ON },
  bookshelf: { face: FRONT, ahead: "shelf.books", at: "enter" },
  chess_table: null,
  cigar_chair: { face: ON, behind: "cigar_chair.back" },
  coffee_machine: { face: FRONT, ahead: "coffee.group" },
  coffee_table: { face: FRONT, ahead: "puzzle.tray" },
  console: null,
  cryo_pod: null,
  dna_helix: { face: FRONT, ahead: "helix.console" },
  drawing_table: { face: FRONT, ahead: "drawing.sheet" },
  editing_desk: { face: FRONT, ahead: "console.body" },
  fridge: { face: FRONT, ahead: "fridge.door.panel" },
  gallery: { face: FRONT, ahead: "face.canvas" },
  garden_bench: { face: ON, behind: "bench.backslat" },
  glass_wall: { face: FRONT, ahead: "glasswall.pane" },
  hacker_station: { face: FRONT, ahead: "keyboard" },
  hanging_chair: { face: ON, behind: "swing.backcushion" },
  hologram: null,
  ice_cream_counter: { face: FRONT, ahead: "ice_counter.tub", at: "enter" },
  jump_rope: null,
  kanban: { face: FRONT, ahead: "panel.board" },
  kitchen_island: { face: FRONT, ahead: "island.bowl" },
  light_table: { face: FRONT, ahead: "table.lightbox" },
  magnet_board: { face: FRONT, ahead: "face.surface" },
  mail_tube: { face: FRONT, ahead: "tube.plate" },
  microfilm: { face: FRONT, ahead: "screen.reader" },
  mirror: { face: FRONT, ahead: "face.mirror" },
  music_player: { face: FRONT, ahead: "turntable.platter" },
  obsidian_table: null,
  orb_bench: { face: FRONT, ahead: "bench.pad" },
  orb_cabinet: { face: FRONT, ahead: "cabinet.orb" },
  pantry: { face: FRONT, ahead: "pantry.door.panel", at: "enter" },
  planet_model: null,
  plant_wall: { face: FRONT, ahead: "plantwall.leaves" },
  planter: null,
  plasma_core: { face: FRONT, ahead: "core.console" },
  pull_up_bar: { face: ON, ahead: "pullup.bar" },
  punch_bag: null,
  robot_bay: null,
  robot_station: { face: FRONT, ahead: "screen.deck" },
  samovar: { face: FRONT, ahead: "samovar.tap", at: "enter" },
  sand_stove: { face: FRONT, ahead: "sand_stove.sand", at: "enter" },
  scan_cabin: null,
  sculpture: null,
  showcase: { face: FRONT, ahead: "showcase.glass" },
  shower: null,
  sofa: { face: ON, behind: "sofa.back", moves: ["sit_brief.sofa"] },
  switch_panel: { face: FRONT, ahead: "panel.front" },
  swivel_chair: { face: ON, behind: "swivel.back", moves: ["nap.swivel_chair"] },
  synthesizer: { face: FRONT, ahead: "synth.key" },
  synthesizer_food: { face: FRONT, ahead: "synth.plate", moves: ["drink"] },
  telescope: { face: SIDE, ahead: "telescope.eyepiece" },
  toilet: { face: ON, behind: "wc.cistern" },
  treadmill: { face: ON, ahead: "tread.console" },
  tv: { face: FRONT, ahead: "screen.tv" },
  typewriter: { face: FRONT, ahead: "typewriter.keys" },
  wardrobe: { face: FRONT, ahead: "wardrobe.door" },
  washbasin: { face: FRONT, ahead: "vanity.basin" },
  washing_machine: { face: FRONT, ahead: "washer.drum" },
  water_wall: { face: FRONT, ahead: "face.water" },
  weight_bench: { face: ON, behind: "rack.upright" },
  whiteboard: { face: FRONT, ahead: "panel.board" },
  window_seat: { face: ON, behind: "seat.back" },
  wine_corner: { face: FRONT, ahead: "wine.counter" },
};
