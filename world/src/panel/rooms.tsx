import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import {
  DoorOpen,
  Grid3x3,
  Activity,
  Archive,
  Armchair,
  ArrowDown,
  Atom,
  AudioWaveform,
  BatteryCharging,
  BedDouble,
  Bot,
  BowArrow,
  Box,
  Boxes,
  ChefHat,
  Cigarette,
  Clapperboard,
  CircleDot,
  Coffee,
  CookingPot,
  Cpu,
  Cylinder,
  Crown,
  Database,
  Disc3,
  Dna,
  Droplets,
  Dumbbell,
  Fish,
  Flame,
  Footprints,
  Gamepad2,
  Gauge,
  Gem,
  Goal,
  Guitar,
  HeartPulse,
  Hexagon,
  IceCreamCone,
  Image,
  Images,
  Inbox,
  Joystick,
  Kanban,
  Keyboard,
  Layers,
  Leaf,
  Library,
  Magnet,
  MicVocal,
  Microwave,
  Martini,
  MousePointer2,
  Music,
  Music2,
  Music4,
  Orbit,
  Package,
  Palette,
  PenTool,
  PersonStanding,
  Piano,
  Popcorn,
  Presentation,
  Projector,
  Refrigerator,
  Scan,
  ScanFace,
  ScrollText,
  ShowerHead,
  Shirt,
  Snowflake,
  Sofa,
  Sparkles,
  Sprout,
  Star,
  Table2,
  Target,
  Telescope,
  Terminal,
  ToggleRight,
  TreePine,
  Trophy,
  Tv,
  Users,
  UsersRound,
  Utensils,
  UtensilsCrossed,
  Volleyball,
  WashingMachine,
  Waves,
  Frame,
  Shapes,
  Waypoints,
  Wind,
  Wine,
  Wrench,
  Zap,
  Umbrella,
  Flower2,
  TreePalm,
  Lamp,
  CakeSlice,
  GlassWater,
  Newspaper,
  BookOpen,
  Signpost,
  ClipboardList,
  Fence,
  Landmark,
  Store,
  Heater,
  Sandwich,
  Sun,
  Sunset,
  LifeBuoy,
  Castle,
  Shell,
  Anchor,
  Columns3,
  Mountain,
  Milestone,
  Square,
  Trash2,
  ShoppingBasket,
  SprayCan,
  Recycle,
  type LucideIcon,
} from "lucide-react";

import { ACTIVITIES, ITEMS, NEEDS, TOOLS, type Name } from "../names";
import { ToiletIcon } from "../ui/icons";
import { IconTile, type IconTone } from "../ui/icon-tile";
import { NEED_ICON } from "../ui/status-card";
import { cn } from "../ui/utils";
import { fill, type PlanCopy } from "./info-copy";
import { ROOMS as ROOM_NAMES } from "./story";
import type { Lang } from "./strings";
import type { StationPlan } from "../station/plan";
import { DECOR_NAMES } from "../station/decor-names";
import type { Box as Rect, HouseSpace } from "../house";
import { CORRIDOR, PLAN_DATA, bounds, byPurpose, corridorSpot, furnitureBoxes, innerWalls, outlineOf, spaceRects, stationFacts, windowsOf, type HouseData, type PlanData, type Purpose, type RoomFacts, type Segment } from "./rooms-data";

type Glyph = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;

export const ROOM_ICON: Record<string, LucideIcon> = {
  salon: Sofa,
  yatak: BedDouble,
  banyo: ShowerHead,
  spor: Dumbbell,
  kutuphane: Library,
  komuta: Terminal,
  atolye: PenTool,
  robot: Bot,
  inceleme: Inbox,
  gorusme: Users,
  lab: Dna,
  muzik: Music,
  teras: Telescope,
  bar: Martini,
  oyun: Gamepad2,
  sinema: Clapperboard,
  hobi: Palette,
  bowling: CircleDot,
  okculuk: BowArrow,
  sera: Sprout,
  spa: Droplets,
  makine: Gauge,
  dans: Music4,
  karaoke: MicVocal,
  mutfak: ChefHat,
  koridor: Waypoints,
};

export const ITEM_ICON: Record<string, Glyph> = {
  kitchen_sink: Droplets,
  trash_bin: Trash2,
  trash_chute: Recycle,
  cleaning_closet: SprayCan,
  ironing_board: Shirt,
  laundry_basket: ShoppingBasket,
  mop_dock: SprayCan,
  cafe_table: Coffee,
  restoran_table: UtensilsCrossed,
  bar_stool: Martini,
  bar_high_table: Wine,
  bar_station: GlassWater,
  galeri_artwork: Image,
  galeri_drawing: Palette,
  galeri_sculpture: Shapes,
  galeri_bench: Armchair,
  galeri_pool_seat: Waves,
  park_bench: Armchair,
  park_lawn: Leaf,
  park_picnic: Sandwich,
  park_mat: PersonStanding,
  park_mat_rack: Archive,
  park_kiosk: Store,
  park_book_shelf: BookOpen,
  park_pull_up_bar: Dumbbell,
  park_parallel_bars: Dumbbell,
  park_stretch: PersonStanding,
  park_track: Footprints,
  park_trail: Footprints,
  park_jetty: Anchor,
  plaj_lane: Waves,
  plaj_lounger: Sun,
  plaj_towel: Shirt,
  plaj_sandcastle: Castle,
  plaj_sunset_bench: Sunset,
  plaj_skip: Shell,
  plaj_towel_shelf: Archive,
  plaj_toy_rack: Package,
  plaj_buffet: Store,
  plaj_book_shelf: BookOpen,
  coffee_machine: Coffee,
  synthesizer_food: UtensilsCrossed,
  fridge: Refrigerator,
  pantry: Package,
  kitchen_island: ChefHat,
  dining_table: Utensils,
  sofa: Sofa,
  coffee_table: Table2,
  tv: Tv,
  swivel_chair: Armchair,
  music_player: Disc3,
  record_shelf: Disc3,
  listening_chair: Armchair,
  glass_wall: Star,
  plant_wall: Leaf,
  bookshelf: Library,
  armchair: Armchair,
  bed: BedDouble,
  cryo_pod: Snowflake,
  wardrobe: Shirt,
  mirror: ScanFace,
  vanity: Sparkles,
  aquarium: Fish,
  hanging_chair: Armchair,
  telescope: Telescope,
  wine_corner: Wine,
  washbasin: Droplets,
  shower: ShowerHead,
  toilet: ToiletIcon,
  washing_machine: WashingMachine,
  pull_up_bar: PersonStanding,
  weight_bench: Dumbbell,
  jump_rope: Activity,
  punch_bag: Target,
  treadmill: Footprints,
  orb_cabinet: Database,
  light_table: Images,
  hologram: UsersRound,
  orb_bench: Gem,
  hacker_station: Terminal,
  plasma_core: Atom,
  kanban: Kanban,
  switch_panel: ToggleRight,
  typewriter: Keyboard,
  drawing_table: PenTool,
  synthesizer: AudioWaveform,
  whiteboard: Presentation,
  robot_station: Bot,
  robot_bay: Cpu,
  mail_tube: Inbox,
  magnet_board: Magnet,
  microfilm: ScrollText,
  editing_desk: Clapperboard,
  obsidian_table: Users,
  scan_cabin: Scan,
  dna_helix: Dna,
  chess_table: Crown,
  planet_model: Orbit,
  gallery: Image,
  garden_bench: TreePine,
  water_wall: Waves,
  showcase: Box,
  sculpture: Hexagon,
  window_seat: Star,
  bench: Armchair,
  console: Archive,
  planter: Sprout,
  ashtray_stand: Cigarette,
  cigar_chair: Armchair,
  samovar: CookingPot,
  sand_stove: Flame,
  ice_cream_counter: IceCreamCone,
  pool_table: Trophy,
  ping_pong_table: Volleyball,
  foosball_table: Goal,
  arcade_cabinet: Joystick,
  pinball_machine: Zap,
  go_table: Grid3x3,
  dartboard: Target,
  game_console: Gamepad2,
  cinema_seat: Armchair,
  bowling_lane: CircleDot,
  cinema_screen: Projector,
  popcorn_machine: Popcorn,
  bow_rack: BowArrow,
  archery_target: Target,
  plant_bed: Sprout,
  bar_counter: Martini,
  piano: Piano,
  harp: Music4,
  guitar: Guitar,
  violin: Music2,
  flute: Wind,
  craft_table: PenTool,
  pottery_wheel: Hexagon,
  workbench: Wrench,
  easel: Palette,
  train_table: Waypoints,
  puzzle_table: Boxes,
  yoga_mat: PersonStanding,
  meditation_cushion: Sparkles,
  juggling_spot: CircleDot,
  control_console: Gauge,
  karaoke_stage: MicVocal,
  karaoke_booth: Sofa,
  swimming_pool: Waves,
  pool_lounger: Sofa,
  sauna: Flame,
  steam_room: Wind,
  jacuzzi: Droplets,
  massage_table: HeartPulse,
  massage_chair: Armchair,
  changing_cabin: DoorOpen,
  jukebox: Disc3,
  studio_fridge: Refrigerator,
  studio_pantry: Archive,
  studio_sink: Droplets,
  studio_counter: ChefHat,
  studio_stove: Flame,
  fryer: CookingPot,
  studio_oven: Microwave,
  studio_table: UtensilsCrossed,
  power_panel: Zap,
  water_recycler: Cylinder,
  oxygen_scrubber: Wind,
  battery_bank: BatteryCharging,
  dance_mark: Footprints,
  ballet_barre: PersonStanding,
  studio_sound: AudioWaveform,
  studio_bench: Armchair,
};

const TOOLS_SHOWN = 4;

type Tone = { tile: IconTone; fill: string; fillOn: string; line: string; lineOn: string; item: string; text: string; swatch: string; ring: string; wash: string };

export const TONE: Record<Purpose, Tone> = {
  life: {
    tile: "cyan",
    fill: "fill-brand-cyan/[0.07]",
    fillOn: "fill-brand-cyan/[0.2]",
    line: "stroke-brand-cyan/45",
    lineOn: "stroke-brand-cyan",
    item: "fill-brand-cyan/50",
    text: "text-brand-cyan",
    swatch: "bg-brand-cyan",
    ring: "ring-brand-cyan/55",
    wash: "bg-gradient-to-b from-brand-cyan/[0.07] to-transparent",
  },
  work: {
    tile: "violet",
    fill: "fill-brand-violet/[0.09]",
    fillOn: "fill-brand-violet/[0.24]",
    line: "stroke-brand-violet/55",
    lineOn: "stroke-brand-lavender",
    item: "fill-brand-lavender/50",
    text: "text-brand-lavender",
    swatch: "bg-brand-violet",
    ring: "ring-brand-violet/60",
    wash: "bg-gradient-to-b from-brand-violet/[0.08] to-transparent",
  },
  leisure: {
    tile: "pink",
    fill: "fill-brand-pink/[0.07]",
    fillOn: "fill-brand-pink/[0.2]",
    line: "stroke-brand-pink/45",
    lineOn: "stroke-brand-pink",
    item: "fill-brand-pink/50",
    text: "text-brand-pink",
    swatch: "bg-brand-pink",
    ring: "ring-brand-pink/55",
    wash: "bg-gradient-to-b from-brand-pink/[0.07] to-transparent",
  },
  soon: {
    tile: "muted",
    fill: "fill-foreground/[0.02]",
    fillOn: "fill-foreground/[0.07]",
    line: "stroke-foreground/30",
    lineOn: "stroke-foreground/70",
    item: "fill-foreground/40",
    text: "text-muted-foreground",
    swatch: "bg-muted-foreground",
    ring: "ring-foreground/30",
    wash: "",
  },
};

function name(table: Record<string, Name>, id: string, lang: Lang): string {
  return table[id]?.[lang] ?? id;
}

function number(lang: Lang, v: number, digits = 1): string {
  return new Intl.NumberFormat(lang === "tr" ? "tr-TR" : "en-GB", { maximumFractionDigits: digits }).format(v);
}

export function stationDims(lang: Lang, h: HouseData = PLAN_DATA.house): string {
  return extentDims(lang, bounds(h));
}

export function extentDims(lang: Lang, [x0, y0, x1, y1]: Rect): string {
  return `${number(lang, Math.round(x1 - x0), 0)} × ${number(lang, Math.round(y1 - y0), 0)}`;
}

export function sizeOf(r: RoomFacts, lang: Lang): { dims: string; area: string } | null {
  if (!r.rect) return null;
  return { dims: `${number(lang, r.rect.w)} × ${number(lang, r.rect.h)}`, area: number(lang, r.rect.w * r.rect.h, 0) };
}

function roomArea(facts: RoomFacts[]): number {
  return facts.reduce((a, r) => a + (r.rect ? r.rect.w * r.rect.h : 0), 0);
}

const pts = (x: number, y: number, w: number, h: number) => `${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`;
const segPath = (list: Segment[]) => list.map((s) => `M${s.x1} ${s.y1}L${s.x2} ${s.y2}`).join("");

function labelLines(text: string, width: number): { lines: string[]; size: number } {
  const fits = (t: string, s: number) => t.length * 0.6 * s <= width - 1.2;
  const base = 1.05;
  if (fits(text, base)) return { lines: [text], size: base };
  const words = text.split(" ");
  if (words.length > 1) {
    const cut = Math.ceil(words.length / 2);
    const lines = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
    const longest = Math.max(...lines.map((l) => l.length));
    const size = Math.max(0.78, Math.min(base, (width - 1.2) / (longest * 0.6)));
    return { lines, size };
  }
  return { lines: [text], size: Math.max(0.72, (width - 1.2) / (text.length * 0.6)) };
}

function Label({ x, y, width, icon: Icon, text, on, tone }: { x: number; y: number; width: number; icon: LucideIcon; text: string; on: boolean; tone: Tone }) {
  const { lines, size } = labelLines(text, width);
  const icon = 1.9;
  const top = y - (icon + 0.45 + lines.length * size * 1.15) / 2;
  return (
    <g className="pointer-events-none" data-label={text} data-icon={Icon.displayName}>
      <Icon x={x - icon / 2} y={top} width={icon} height={icon} strokeWidth={1.75} className={cn("transition-colors duration-200", on ? tone.text : "text-foreground/55")} aria-hidden="true" />
      <text x={x} y={top + icon + 0.45 + size * 0.85} textAnchor="middle" fontSize={size} fontWeight={600} paintOrder="stroke" strokeWidth={0.24} strokeLinejoin="bevel" className={cn("stroke-card transition-colors duration-200", on ? "fill-foreground" : "fill-foreground/75")}>
        {lines.map((l, i) => (
          <tspan key={l} x={x} dy={i === 0 ? 0 : size * 1.15}>
            {l}
          </tspan>
        ))}
      </text>
    </g>
  );
}

// data and station default to the live house and station; tests pass changed data to prove the plan follows it.
type PlanProps = { lang: Lang; p: PlanCopy; active: string | null; onActive: (key: string | null) => void; onOpen: (key: string) => void; data?: PlanData; station?: StationPlan | null };

function interactive(key: string, label: string, { onActive, onOpen }: Pick<PlanProps, "onActive" | "onOpen">) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    "data-plan-room": key,
    onMouseEnter: () => onActive(key),
    onMouseLeave: () => onActive(null),
    onFocus: () => onActive(key),
    onBlur: () => onActive(null),
    onClick: () => onOpen(key),
    onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      onOpen(key);
    },
  };
}

// A place's name and icon: a house room's from the room maps, a station venue's or section's from the station copy and
// the venue and section icon maps. Everything that names or marks a place on the plan, its card and the side panel
// goes through these, so a venue is named and marked the way a room is.
function placeName(r: RoomFacts, lang: Lang, p: PlanCopy): string {
  const pl = r.place;
  if (!pl) return name(ROOM_NAMES, r.key, lang);
  return pl.section ? (p.station.sections[pl.section as keyof PlanCopy["station"]["sections"]] ?? pl.section) : (p.station.venues[pl.venue as keyof PlanCopy["station"]["venues"]] ?? pl.venue);
}

function placeIcon(r: RoomFacts): LucideIcon {
  const pl = r.place;
  if (!pl) return ROOM_ICON[r.key] ?? Layers;
  return (pl.section ? SECTION_ICON[pl.section] : VENUE_ICON[pl.venue]) ?? Layers;
}

// A venue's or section's role line, from its data: where it is, whether it is open, and what happens there.
export function placeRole(r: RoomFacts, _lang: Lang, p: PlanCopy, roles: Record<string, string>): string {
  const pl = r.place;
  if (!pl) return roles[r.key] ?? "";
  const where = pl.section ? fill(p.station.role.inVenue, { v: p.station.venues[pl.venue as keyof PlanCopy["station"]["venues"]] ?? pl.venue }) : p.station.role.outside;
  const state = pl.pending ? p.station.soon : p.station.open;
  // One short sentence, as a room's: where it is, whether it is open, and what it is for. The full list of what
  // happens there is the card's and the side panel's "Here" section.
  const what = p.station.role.what[(pl.section ?? pl.venue) as keyof PlanCopy["station"]["role"]["what"]];
  return what ? `${where}, ${state} · ${what}` : `${where}, ${state}`;
}

function ariaOf(r: RoomFacts, lang: Lang, p: PlanCopy): string {
  const s = sizeOf(r, lang);
  return [placeName(r, lang, p), s ? fill(p.size, { v: s.dims }) : p.between, p.purposes[r.purpose].title, ...(r.place ? [r.place.pending ? p.station.soon : p.station.open] : [])].join(", ");
}

// Open spaces between the rooms take their look from their kind in the layout: a courtyard is a finished garden, drawn
// solid in the house's success green; a reserved space is not built yet and keeps the grey, dashed "coming soon" look.
const COURT_TONE: Tone = { ...TONE.soon, fill: "fill-success/[0.07]", fillOn: "fill-success/[0.16]", line: "stroke-success/50", lineOn: "stroke-success", text: "text-success", swatch: "bg-success", ring: "ring-success/50" };
export const SPACE_LOOK: Record<HouseSpace["kind"], { off: string; on: string; dashed: boolean; tone: Tone }> = {
  court: { off: "fill-success/[0.07] stroke-success/50", on: "fill-success/[0.16] stroke-success", dashed: false, tone: COURT_TONE },
  reserved: { off: "fill-foreground/[0.025] stroke-foreground/20", on: "fill-foreground/[0.06] stroke-foreground/40", dashed: true, tone: TONE.soon },
};
export const SPACE_ICON: Record<HouseSpace["kind"], LucideIcon> = { court: Leaf, reserved: Layers };

export const VENUE_ICON: Record<string, LucideIcon> = { kafe: Coffee, park: TreePine, kamp: Flame, plaj: Waves, galeri: Images };

// The station loads after the house; the plan grows to show it once it has.
function useStationPlan(): StationPlan | null {
  const [plan, setPlan] = useState<StationPlan | null>(null);
  useEffect(() => {
    let live = true;
    void import("../station/plan")
      .then((m) => {
        if (live) setPlan(m.stationPlan());
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return plan;
}

// Furniture silhouettes: one rectangle per item or decor piece the world draws, in a room, the corridor, a venue, a
// section or the street. Every one is tagged so the plan's test can match them one-to-one with the data.
function Silhouettes({ boxes, className, inset = 0 }: { boxes: Rect[]; className: string; inset?: number }) {
  return (
    <>
      {boxes.map((box, i) => (
        <rect key={i} data-silhouette={box.join(",")} x={box[0] + inset} y={box[1] + inset} width={Math.max(0.02, box[2] - box[0] - inset * 2)} height={Math.max(0.02, box[3] - box[1] - inset * 2)} className={className} />
      ))}
    </>
  );
}

// The station's open places wear the house's leisure tone (they are where pastimes happen); what is not open yet stays
// grey with a dashed outline, like a house room still to come. Both come straight from the station data.
export function venueTone(pending: boolean): { purpose: Purpose; tone: Tone } {
  return pending ? { purpose: "soon", tone: TONE.soon } : { purpose: "leisure", tone: TONE.leisure };
}

// A station venue or section drawn exactly as a house room is: the same interactive group (hover, focus, click and
// Enter open its card), the same fill, silhouette, wall, outline, focus ring and label, each with the same "on" state.
function PlaceShape({ r, lang, p, active, onActive, onOpen }: { r: RoomFacts; lang: Lang; p: PlanCopy } & Pick<PlanProps, "active" | "onActive" | "onOpen">) {
  const pl = r.place!;
  const [x0, y0, x1, y1] = pl.box;
  const on = active === r.key;
  const tone = TONE[r.purpose];
  const label = placeName(r, lang, p);
  return (
    <g
      key={r.key}
      {...interactive(r.key, ariaOf(r, lang, p), { onActive, onOpen })}
      {...(pl.section ? { "data-plan-section": pl.section } : { "data-plan-place": pl.venue })}
      data-tone={r.purpose}
      data-dashed={r.purpose === "soon" ? "1" : "0"}
      data-pending={pl.pending ? "1" : "0"}
      data-active={on || undefined}
      className="group cursor-pointer outline-none"
    >
      <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={cn("transition-colors duration-200", on ? tone.fillOn : tone.fill)} />
      <Silhouettes boxes={pl.silhouettes} className={cn("transition-colors duration-200", on ? tone.item : SILHOUETTE)} />
      {pl.walls.map((w, i) => (
        <rect key={`w${i}`} data-plan-wall={w.join(",")} x={w[0]} y={w[1]} width={w[2] - w[0]} height={w[3] - w[1]} className={cn("transition-colors duration-200", on ? tone.item : "fill-foreground/45")} />
      ))}
      <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={cn("fill-none transition-colors duration-200", on ? tone.lineOn : tone.line)} strokeWidth={on ? 2 : 1.25} strokeDasharray={r.purpose === "soon" ? "5 4" : undefined} vectorEffect="non-scaling-stroke" />
      <polygon points={pts(x0 - 0.35, y0 - 0.35, x1 - x0 + 0.7, y1 - y0 + 0.7)} className="fill-none stroke-ring opacity-0 group-focus-visible:opacity-100" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <Label x={(x0 + x1) / 2} y={(y0 + y1) / 2} width={x1 - x0} icon={placeIcon(r)} text={pl.pending ? `${label} · ${p.station.soon}` : label} on={on} tone={tone} />
    </g>
  );
}

// The resting tone of every furniture silhouette on the plan, house and station alike.
export const SILHOUETTE = "fill-foreground/[0.09]";
// Street furniture sits on the bare station deck, so it is drawn a little stronger, each piece kept apart by a hairline.
export const STREET = "fill-foreground/[0.2]";

// Icons for the decor pieces that stand in the station's venues, keyed like decor-names.ts.
export const DECOR_ICON: Record<string, Glyph> = {
  "ada tarhi": Sprout,
  "anit heykeli": Landmark,
  "arka rafi": Archive,
  "ates masasi": Flame,
  "ayakli menu": ClipboardList,
  "bahce kanepesi": Sofa,
  "banket": Sofa,
  "bufe arka tezgahi": Store,
  "bufe soguk ucu": Refrigerator,
  "bulasik hatti": Droplets,
  "cakil bahcesi": Mountain,
  "cam paravan": Columns3,
  "cankurtaran kulesi": LifeBuoy,
  "cayiri": Leaf,
  "cicek masasi": Flower2,
  "citi": Fence,
  "dergi rafi": Newspaper,
  "dusu": ShowerHead,
  "duvar rafi": Archive,
  "gazete standi": Newspaper,
  "goleti": Waves,
  "havlu dolabi": Archive,
  "ic bitkisi": Sprout,
  "icecek istasyonu": GlassWater,
  "isitici": Heater,
  "kaidesi": Square,
  "kamis tarhi": Leaf,
  "kanepe": Sofa,
  "kapi saksisi": Sprout,
  "karsilama kursusu": Presentation,
  "kokteyl panosu": Martini,
  "koltuk": Armchair,
  "kumul tarhi": Leaf,
  "lambasi": Lamp,
  "menu panosu": ClipboardList,
  "mutfak adasi": ChefHat,
  "mutfak rafi": Archive,
  "ocak istasyonu": CookingPot,
  "ornek agaci": TreePine,
  "oturma duvari": Armchair,
  "palmiyesi": TreePalm,
  "parapet saksisi": Sprout,
  "pasta dolabi": CakeSlice,
  "pencere saksisi": Sprout,
  "pergola banki": Armchair,
  "pergola dikmesi": Columns3,
  "pilonu": Milestone,
  "piyano": Piano,
  "piyano taburesi": Piano,
  "saksi": Sprout,
  "saksisi": Sprout,
  "sarap duvari": Wine,
  "sarap kasasi": Wine,
  "sarap kulesi": Wine,
  "sehpa": Table2,
  "sehpasi": Table2,
  "semsiyesi": Umbrella,
  "sergi masasi": Table2,
  "servis dolabi": Archive,
  "servis istasyonu": Utensils,
  "sise dolabi": Wine,
  "sogutucu": Refrigerator,
  "sokak banki": Armchair,
  "su kanali": Waves,
  "tabela": Signpost,
  "tarhi": Flower2,
  "teras citi": Fence,
  "teras grubu": Sofa,
  "teras masasi": Table2,
  "tezgah ucu": Utensils,
  "tezgahi": Utensils,
  "ufuk siniri": Sunset,
  "vestiyer": Shirt,
  "vitrini": Gem,
  "wc bitkisi": Sprout,
  "wc lavabosu": Droplets,
  "yakinda adasi": Sprout,
  "yan sehpa": Table2,
  "yansima havuzu": Waves,
};

// A piece's name and icon on a card or the side panel: an item by its item kind, a venue's decor piece by its decor name.
function itemName(kind: string, lang: Lang): string {
  return kind.startsWith("decor:") ? (DECOR_NAMES[kind.slice(6)]?.[lang] ?? kind.slice(6)) : name(ITEMS, kind, lang);
}

export function itemIcon(kind: string): Glyph | undefined {
  return kind.startsWith("decor:") ? DECOR_ICON[kind.slice(6)] : ITEM_ICON[kind];
}

export const SECTION_ICON: Record<string, LucideIcon> = { kafe: Coffee, restoran: UtensilsCrossed, bar: Martini, galeri_salon: Frame, galeri_havuz: Waves, galeri_bahce: Shapes };

export function StationLayer({ plan, p, lang, places, active, onActive, onOpen }: { plan: StationPlan; p: PlanCopy; lang: Lang; places: RoomFacts[] } & Pick<PlanProps, "active" | "onActive" | "onOpen">) {
  return (
    <g data-plan-station role="group" aria-label={p.station.label}>
      {plan.deck.map((d, i) => (
        <polygon key={`d${i}`} points={pts(d[0], d[1], d[2] - d[0], d[3] - d[1])} className="fill-foreground/[0.025]" />
      ))}
      {plan.paving.map((d, i) => (
        <rect key={`p${i}`} x={d[0]} y={d[1]} width={d[2] - d[0]} height={d[3] - d[1]} className="fill-foreground/[0.08]" />
      ))}
      <g data-plan-street>
        <Silhouettes boxes={plan.street} className={STREET} inset={0.04} />
        {plan.marks.map((m, i) => (
          <rect key={`m${i}`} data-plan-mark={m.kind} x={m.box[0]} y={m.box[1]} width={m.box[2] - m.box[0]} height={m.box[3] - m.box[1]} className={m.kind === "tree" ? "fill-success/35 stroke-success/70" : "fill-warning/90"} strokeWidth={m.kind === "tree" ? 1 : 0} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
      <rect data-plan-airlock x={plan.airlock[0]} y={plan.airlock[1]} width={plan.airlock[2] - plan.airlock[0]} height={plan.airlock[3] - plan.airlock[1]} className="fill-brand-cyan/30 stroke-brand-cyan/80" strokeWidth={1.25} vectorEffect="non-scaling-stroke">
        <title>{p.station.airlock}</title>
      </rect>
      {plan.venues.map((v) => {
        const name = p.station.venues[v.id as keyof PlanCopy["station"]["venues"]] ?? v.id;
        const { purpose, tone } = venueTone(v.pending);
        const parts = v.sections.map((s) => `${p.station.sections[s.id as keyof PlanCopy["station"]["sections"]] ?? s.id} (${s.pending ? p.station.soon : p.station.open})`);
        const said = [`${name}, ${v.pending ? p.station.soon : p.station.open}`, ...parts].join("; ");
        const [vx0, vy0, vx1, vy1] = v.box;
        const mine = places.filter((r) => r.place?.venue === v.id);
        const inPlace = new Set(mine.flatMap((r) => r.place!.walls.map((w) => w.join(","))));
        return (
          <g key={v.id} data-plan-venue={v.id} data-tone={purpose} data-pending={v.pending ? "1" : "0"} aria-label={said} role="group">
            {v.sections.length > 0 && <polygon points={pts(vx0, vy0, vx1 - vx0, vy1 - vy0)} className={cn("fill-none", tone.line)} strokeWidth={1.25} strokeDasharray={v.pending ? "5 4" : undefined} vectorEffect="non-scaling-stroke" />}
            {v.sections.length > 0 && (
              <g data-plan-venue-rest>
                <Silhouettes boxes={v.items} className={SILHOUETTE} />
              </g>
            )}
            {mine.map((r) => (
              <PlaceShape key={r.key} r={r} lang={lang} p={p} active={active} onActive={onActive} onOpen={onOpen} />
            ))}
            {v.walls
              .filter((w) => !inPlace.has(w.join(",")))
              .map((w, i) => (
                <rect key={`w${i}`} data-plan-wall={w.join(",")} x={w[0]} y={w[1]} width={w[2] - w[0]} height={w[3] - w[1]} className="fill-foreground/45" />
              ))}
            {v.gates.map((g, i) => (
              <rect key={i} data-plan-gate={g.join(",")} x={g[0]} y={g[1]} width={g[2] - g[0]} height={g[3] - g[1]} className="fill-brand-cyan/70" />
            ))}
          </g>
        );
      })}
      <polygon data-plan-deck-edge points={pts(plan.houseBlock[0], plan.houseBlock[1], plan.houseBlock[2] - plan.houseBlock[0], plan.houseBlock[3] - plan.houseBlock[1])} className="fill-none stroke-brand-cyan/40" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <polygon points={pts(plan.hull[0], plan.hull[1], plan.hull[2] - plan.hull[0], plan.hull[3] - plan.hull[1])} className="fill-none stroke-foreground/30" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export function Plan({ lang, p, active, onActive, onOpen, data = PLAN_DATA, station: given }: PlanProps) {
  const loaded = useStationPlan();
  const station = given === undefined ? loaded : given;
  const h = data.house;
  const b = bounds(h);
  const pad = 1.4;
  const foot = 3.4;
  const [x0, y0, x1, y1] = b;
  const [vx0, vy0, vx1, vy1] = station ? [Math.min(x0, station.hull[0]), Math.min(y0, station.hull[1]), Math.max(x1, station.hull[2]), Math.max(y1, station.hull[3])] : b;
  const corridor = data.facts.find((r) => r.key === CORRIDOR);
  const spot = corridorSpot(0.5, h);
  const lines: string[] = [];
  for (let x = Math.ceil(x0 / 5) * 5; x <= x1; x += 5) lines.push(`M${x} ${y0}L${x} ${y1}`);
  for (let y = Math.ceil(y0 / 5) * 5; y <= y1; y += 5) lines.push(`M${x0} ${y}L${x1} ${y}`);
  const corridorOn = active === CORRIDOR;
  return (
    <svg data-plan viewBox={`${vx0 - pad} ${vy0 - pad} ${vx1 - vx0 + pad * 2} ${vy1 - vy0 + pad * 2 + foot}`} role="group" aria-label={p.label} className="block h-auto w-full select-none">
      {station && <StationLayer plan={station} p={p} lang={lang} places={stationFacts(station)} active={active} onActive={onActive} onOpen={onOpen} />}
      <g
        {...(corridor ? interactive(CORRIDOR, ariaOf(corridor, lang, p), { onActive, onOpen }) : {})}
        className="group cursor-pointer outline-none"
      >
        <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={cn("transition-colors duration-200", corridorOn ? "fill-foreground/[0.07]" : "fill-foreground/[0.03]")} />
        <path d={lines.join("")} className="stroke-foreground/[0.05]" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {spaceRects(h).map((r) => {
          const look = SPACE_LOOK[r.kind];
          const label = p.spaces[r.kind];
          return (
            <g key={r.key} data-space={r.key} data-kind={r.kind} data-dashed={look.dashed ? "1" : "0"}>
              <polygon points={pts(r.x, r.y, r.w, r.h)} className={cn("transition-colors duration-200", corridorOn ? look.on : look.off)} strokeWidth={1} strokeDasharray={look.dashed ? "4 3" : undefined} vectorEffect="non-scaling-stroke" />
              <Label x={r.x + r.w / 2} y={r.y + r.h / 2} width={r.w} icon={SPACE_ICON[r.kind]} text={label} on={corridorOn} tone={look.tone} />
            </g>
          );
        })}
        <Silhouettes boxes={furnitureBoxes(CORRIDOR, h)} className={cn("transition-colors duration-200", corridorOn ? "fill-foreground/40" : SILHOUETTE)} />
        <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={cn("fill-none transition-colors duration-200", corridorOn ? "stroke-foreground/70" : "stroke-foreground/30")} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <polygon points={pts(x0 - 0.5, y0 - 0.5, x1 - x0 + 1, y1 - y0 + 1)} className="fill-none stroke-ring opacity-0 group-focus-visible:opacity-100" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {corridor && <Label x={spot.x} y={spot.y} width={9} icon={ROOM_ICON[CORRIDOR]} text={name(ROOM_NAMES, CORRIDOR, lang)} on={corridorOn} tone={TONE[corridor.purpose]} />}
      </g>
      <path d={segPath(windowsOf(b, h))} className="stroke-brand-cyan/70" strokeWidth={3} vectorEffect="non-scaling-stroke" />
      {data.facts.filter((r) => r.rect).map((r) => {
        const rect = r.rect!;
        const on = active === r.key;
        const tone = TONE[r.purpose];
        return (
          <g key={r.key} {...interactive(r.key, ariaOf(r, lang, p), { onActive, onOpen })} data-tone={r.purpose} data-dashed={r.purpose === "soon" ? "1" : "0"} data-active={on || undefined} className="group cursor-pointer outline-none">
            <polygon points={pts(rect.x, rect.y, rect.w, rect.h)} className={cn("transition-colors duration-200", on ? tone.fillOn : tone.fill)} />
            <Silhouettes boxes={furnitureBoxes(r.key, h)} className={cn("transition-colors duration-200", on ? tone.item : SILHOUETTE)} />
            {innerWalls(r.key, h).map((w, i) => (
              <rect key={`w${i}`} data-plan-wall={w.join(",")} x={w[0]} y={w[1]} width={w[2] - w[0]} height={w[3] - w[1]} className={cn("transition-colors duration-200", on ? tone.item : "fill-foreground/30")} />
            ))}
            <path
              d={segPath(outlineOf(r.key, h))}
              className={cn("fill-none transition-colors duration-200", on ? tone.lineOn : tone.line)}
              strokeWidth={on ? 2 : 1.25}
              strokeDasharray={r.purpose === "soon" ? "5 4" : undefined}
              vectorEffect="non-scaling-stroke"
            />
            <polygon points={pts(rect.x - 0.35, rect.y - 0.35, rect.w + 0.7, rect.h + 0.7)} className="fill-none stroke-ring opacity-0 group-focus-visible:opacity-100" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <Label x={rect.x + rect.w / 2} y={rect.y + rect.h / 2} width={rect.w} icon={ROOM_ICON[r.key] ?? Layers} text={name(ROOM_NAMES, r.key, lang)} on={on} tone={tone} />
          </g>
        );
      })}
      <g className="pointer-events-none" aria-hidden="true">
        <path d={`M${vx0} ${vy1 + 1.6}L${vx0 + 10} ${vy1 + 1.6}M${vx0} ${vy1 + 1.1}L${vx0} ${vy1 + 2.1}M${vx0 + 10} ${vy1 + 1.1}L${vx0 + 10} ${vy1 + 2.1}M${vx0 + 5} ${vy1 + 1.35}L${vx0 + 5} ${vy1 + 1.85}`} className="stroke-foreground/45" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        <text x={vx0 + 10.8} y={vy1 + 1.95} fontSize={0.95} className="fill-muted-foreground">
          {p.scale}
        </text>
        <text x={vx1} y={vy1 + 1.95} fontSize={0.95} textAnchor="end" className="fill-muted-foreground">
          {fill(p.size, { v: extentDims(lang, [vx0, vy0, vx1, vy1]) })}
        </text>
      </g>
    </svg>
  );
}

function MiniPlan({ r, tone, data }: { r: RoomFacts; tone: Tone; data: PlanData }) {
  const hd = data.house;
  if (r.place) {
    const [x0, y0, x1, y1] = r.place.box;
    return (
      <svg data-mini-plan viewBox={`${x0 - 0.6} ${y0 - 0.6} ${x1 - x0 + 1.2} ${y1 - y0 + 1.2}`} className="h-[58px] w-auto max-w-[104px]" aria-hidden="true">
        <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={tone.fill} />
        {r.place.silhouettes.map((box, i) => (
          <rect key={i} x={box[0]} y={box[1]} width={box[2] - box[0]} height={box[3] - box[1]} className={tone.item} />
        ))}
        {r.place.walls.map((w, i) => (
          <rect key={`w${i}`} x={w[0]} y={w[1]} width={w[2] - w[0]} height={w[3] - w[1]} className={tone.item} />
        ))}
        <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={cn("fill-none", tone.lineOn)} strokeWidth={1.25} strokeDasharray={r.purpose === "soon" ? "3 2.5" : undefined} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  if (!r.rect) {
    const [x0, y0, x1, y1] = bounds(hd);
    return (
      <svg data-mini-plan viewBox={`${x0 - 1} ${y0 - 1} ${x1 - x0 + 2} ${y1 - y0 + 2}`} className="h-[58px] w-auto max-w-[104px]" aria-hidden="true">
        <polygon points={pts(x0, y0, x1 - x0, y1 - y0)} className={cn(tone.fill, tone.lineOn)} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {data.facts.filter((x) => x.rect).map((x) => (
          <polygon key={x.key} points={pts(x.rect!.x, x.rect!.y, x.rect!.w, x.rect!.h)} className="fill-card stroke-foreground/20" strokeWidth={0.75} vectorEffect="non-scaling-stroke" />
        ))}
        {furnitureBoxes(r.key, hd).map((box, i) => (
          <rect key={i} x={box[0]} y={box[1]} width={box[2] - box[0]} height={box[3] - box[1]} className={tone.item} />
        ))}
      </svg>
    );
  }
  const { x, y, w, h } = r.rect;
  return (
    <svg data-mini-plan viewBox={`${x - 0.6} ${y - 0.6} ${w + 1.2} ${h + 1.2}`} className="h-[58px] w-auto max-w-[104px]" aria-hidden="true">
      <polygon points={pts(x, y, w, h)} className={tone.fill} />
      {furnitureBoxes(r.key, hd).map((box, i) => (
        <rect key={i} x={box[0]} y={box[1]} width={box[2] - box[0]} height={box[3] - box[1]} className={tone.item} />
      ))}
      <path d={segPath(outlineOf(r.key, hd))} className={cn("fill-none", tone.lineOn)} strokeWidth={1.25} strokeDasharray={r.purpose === "soon" ? "3 2.5" : undefined} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Chip({ icon: Icon, children, className, iconClass }: { icon?: Glyph; children: ReactNode; className?: string; iconClass?: string }) {
  return (
    <li className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-[3px] text-[12px] leading-5 ring-1 ring-inset", className)}>
      {Icon ? <Icon className={cn("size-3.5 shrink-0", iconClass)} aria-hidden="true" /> : <span className={cn("size-1.5 shrink-0 bg-current opacity-60", iconClass)} aria-hidden="true" />}
      {children}
    </li>
  );
}

function Row({ icon: Icon, label, count, children, tone }: { icon: Glyph; label: string; count?: number; children: ReactNode; tone: string }) {
  return (
    <div className="grid gap-x-4 gap-y-2 sm:grid-cols-[116px_minmax(0,1fr)]">
      <dt className="flex items-center gap-2 self-start pt-[3px] text-[12px] font-medium text-muted-foreground">
        <Icon className={cn("size-3.5", tone)} aria-hidden="true" />
        {label}
        {count !== undefined && <span className="text-foreground/40 tabular-nums">{count}</span>}
      </dt>
      <dd className="min-w-0">
        <ul className="flex flex-wrap gap-1.5">{children}</ul>
      </dd>
    </div>
  );
}

function RoomCard({ r, lang, p, role, on, onActive, data }: { r: RoomFacts; lang: Lang; p: PlanCopy; role: string; on: boolean; onActive: (key: string | null) => void; data: PlanData }) {
  const tone = TONE[r.purpose];
  const size = sizeOf(r, lang);
  const empty = r.items.length === 0;
  const rest = r.tools.length - TOOLS_SHOWN;
  return (
    <article
      data-room={r.key}
      data-purpose={r.purpose}
      data-icon={placeIcon(r).displayName}
      data-active={on || undefined}
      tabIndex={-1}
      aria-label={placeName(r, lang, p)}
      onMouseEnter={() => onActive(r.key)}
      onMouseLeave={() => onActive(null)}
      className={cn(
        "relative mb-4 break-inside-avoid overflow-hidden rounded-2xl ring-1 ring-inset outline-none transition-[box-shadow,background-color] duration-300 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        empty ? "bg-card/20 ring-border/50" : "bg-card/45 ring-border/60",
        on && cn("bg-card/80 ring-2", tone.ring),
      )}
    >
      <div aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 top-0 h-24", tone.wash)} />
      <div className="relative flex items-start gap-4 px-5 pt-5">
        <IconTile icon={placeIcon(r)} tone={tone.tile} className="size-11 rounded-xl" />
        <div className="min-w-0 flex-1">
          <h5 className="text-[16px] leading-tight font-semibold tracking-[-0.01em] text-foreground">{placeName(r, lang, p)}</h5>
          <p className="mt-1 text-[13px] leading-5 text-pretty text-muted-foreground">{role}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <MiniPlan r={r} tone={tone} data={data} />
          <p data-room-size className="text-[11.5px] leading-none font-medium whitespace-nowrap text-foreground/60 tabular-nums">
            {size ? (
              <>
                {fill(p.size, { v: size.dims })}
                <span className="text-foreground/35"> · {fill(p.area, { n: size.area })}</span>
              </>
            ) : (
              p.between
            )}
          </p>
        </div>
      </div>
      {empty ? (
        <div data-room-empty className="relative mx-5 mt-5 mb-5 flex items-center gap-3.5 border border-dashed border-border px-4 py-4">
          <span className="grid size-9 shrink-0 place-items-center bg-foreground/[0.04] ring-1 ring-inset ring-border/70">
            <Boxes className="size-4 text-muted-foreground" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-foreground/90">{p.emptyTitle}</p>
            <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{p.emptyBody}</p>
          </div>
        </div>
      ) : (
        <div className="relative mt-5 space-y-4 border-t border-border/50 px-5 pt-4 pb-5">
          {(r.needs.length > 0 || r.pastimes.length > 0 || r.tools.length > 0) && (
            <div data-room-here className="space-y-3">
              <p className="text-[11px] font-semibold tracking-[0.08em] text-foreground/45 uppercase">{p.here}</p>
              <dl className="space-y-2.5">
                {r.needs.length > 0 && (
                  <Row icon={HeartPulse} label={p.needs} tone="text-brand-cyan">
                    {r.needs.map((n) => (
                      <Chip key={n} icon={NEED_ICON[n]} className="bg-brand-cyan/[0.08] text-foreground/90 ring-brand-cyan/25" iconClass="text-brand-cyan">
                        {name(NEEDS, n, lang)}
                      </Chip>
                    ))}
                  </Row>
                )}
                {r.tools.length > 0 && (
                  <Row icon={Wrench} label={p.tools} count={r.tools.length} tone="text-brand-lavender">
                    {r.tools.slice(0, TOOLS_SHOWN).map((t) => (
                      <Chip key={t} className="bg-brand-violet/[0.08] text-foreground/90 ring-brand-violet/25" iconClass="text-brand-lavender">
                        {name(TOOLS, t, lang)}
                      </Chip>
                    ))}
                    {rest > 0 && (
                      <li data-room-more className="inline-flex items-center px-1.5 py-[3px] text-[12px] leading-5 text-foreground/45 tabular-nums">
                        {rest === 1 ? p.moreOne : fill(p.more, { n: rest })}
                      </li>
                    )}
                  </Row>
                )}
                {r.pastimes.length > 0 && (
                  <Row icon={Coffee} label={p.pastimes} count={r.pastimes.length} tone="text-brand-pink">
                    {r.pastimes.map((a) => (
                      <Chip key={a} className="bg-brand-pink/[0.06] text-foreground/80 ring-brand-pink/20" iconClass="text-brand-pink">
                        {name(ACTIVITIES, a, lang)}
                      </Chip>
                    ))}
                  </Row>
                )}
              </dl>
            </div>
          )}
          <div data-room-items className="space-y-2.5">
            <p className="flex items-baseline gap-2 text-[11px] font-semibold tracking-[0.08em] text-foreground/45 uppercase">
              {p.items}
              <span className="font-medium tracking-normal text-foreground/35 tabular-nums">{r.placed}</span>
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {r.items.map((i) => (
                <Chip key={i.kind} icon={itemIcon(i.kind)} className="bg-foreground/[0.035] text-foreground/85 ring-border/70" iconClass="text-muted-foreground">
                  {itemName(i.kind, lang)}
                  {i.count > 1 && <span className="text-[11px] text-foreground/40 tabular-nums">×{i.count}</span>}
                </Chip>
              ))}
            </ul>
          </div>
        </div>
      )}
    </article>
  );
}

function Inspector({ r, lang, p, role }: { r: RoomFacts | null; lang: Lang; p: PlanCopy; role: string }) {
  if (!r)
    return (
      <div data-plan-idle className="flex h-full flex-col justify-end gap-2.5 border-t border-border/60 pt-5">
        <span className="grid size-9 place-items-center bg-foreground/[0.04] text-muted-foreground ring-1 ring-inset ring-border/70">
          <MousePointer2 className="size-4" aria-hidden="true" />
        </span>
        <p className="text-[14px] font-semibold text-foreground">{p.idleTitle}</p>
        <p className="text-[12.5px] leading-5 text-muted-foreground">{p.idleBody}</p>
      </div>
    );
  const tone = TONE[r.purpose];
  const size = sizeOf(r, lang);
  const facts: [string, number][] = [
    [p.stats.items.label, r.placed],
    [p.stats.pastimes.label, r.pastimes.length],
    [p.stats.needs.label, r.needs.length],
  ];
  return (
    <div data-plan-inspect={r.key} className="flex h-full flex-col gap-4 border-t border-border/60 pt-5" aria-live="polite">
      <div className="flex items-center gap-3">
        <IconTile icon={placeIcon(r)} tone={tone.tile} className="size-10 rounded-xl" />
        <div className="min-w-0">
          <p className="truncate text-[15.5px] font-semibold tracking-[-0.01em] text-foreground">{placeName(r, lang, p)}</p>
          <p className={cn("text-[12px] font-medium", tone.text)}>{p.purposes[r.purpose].title}</p>
        </div>
      </div>
      <p className="text-[12.5px] leading-5 text-muted-foreground">{role}</p>
      {r.items.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {r.items.slice(0, 6).map((i) => {
            const Icon = itemIcon(i.kind);
            return (
              <li key={i.kind} className="inline-flex items-center gap-1.5 bg-foreground/[0.04] px-1.5 py-0.5 text-[11.5px] text-foreground/75 ring-1 ring-inset ring-border/60">
                {Icon && <Icon className="size-3 text-muted-foreground" aria-hidden="true" />}
                {itemName(i.kind, lang)}
              </li>
            );
          })}
          {r.items.length > 6 && <li className="px-1 py-0.5 text-[11.5px] text-foreground/45 tabular-nums">+{r.items.length - 6}</li>}
        </ul>
      )}
      <dl className="grid grid-cols-3 gap-2">
        {facts.map(([label, v]) => (
          <div key={label} className="border-l border-border pl-2.5">
            <dt className="truncate text-[11px] text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-[18px] leading-none font-semibold text-foreground tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex items-center justify-between gap-3 text-[12px] text-muted-foreground">
        <span className="tabular-nums">{size ? `${fill(p.size, { v: size.dims })} · ${fill(p.area, { n: size.area })}` : p.between}</span>
        <span className="inline-flex items-center gap-1 text-foreground/70">
          {p.open}
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

function Stat({ label, value, caption }: { label: string; value: number; caption: string }) {
  return (
    <div className="min-w-0 border-l border-border pl-4">
      <dt className="text-[12px] font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-2 text-[30px] leading-none font-semibold tracking-[-0.03em] text-foreground tabular-nums">{value}</dd>
      <dd className="mt-1.5 truncate text-[12px] text-foreground/45">{caption}</dd>
    </div>
  );
}

export function RoomsSection({ lang, p, title, body, kicker, roles, data = PLAN_DATA, station: given }: { lang: Lang; p: PlanCopy; title: string; body: string; kicker: string; roles: Record<string, string>; data?: PlanData; station?: StationPlan | null }) {
  const loaded = useStationPlan();
  const station = given === undefined ? loaded : given;
  // The house's rooms and the station's venues and sections, one list: the plan, side panel, legend, stats and cards
  // all read it, so a venue gets everything a room gets.
  const places = stationFacts(station);
  const facts = [...data.facts, ...places];
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const open = (key: string) => {
    const card = root.current?.querySelector<HTMLElement>(`[data-room="${key}"]`);
    if (!card) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "center" });
    card.focus({ preventScroll: true });
    setPicked(key);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPicked(null), 1800);
  };
  const active = hover ?? picked;
  const shown = facts.find((r) => r.key === active) ?? null;
  const groups = byPurpose(facts);
  const s = data.stats;
  return (
    <section ref={root} data-rooms-section className="space-y-8">
      <div className="space-y-7">
        <div className="max-w-2xl space-y-2">
          <p className="text-[12.5px] font-medium tracking-[0.01em] text-brand-lavender">{kicker}</p>
          <h3 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-balance text-foreground">{title}</h3>
          <p className="text-[14px] leading-6 text-pretty text-muted-foreground">{body}</p>
        </div>
        <dl data-rooms-stats className={cn("grid grid-cols-2 gap-x-6 gap-y-6", places.length > 0 ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
          <Stat label={p.stats.rooms.label} value={s.rooms} caption={fill(p.stats.rooms.caption, { n: number(lang, Math.round(roomArea(data.facts)), 0) })} />
          {places.length > 0 && <Stat label={p.stats.venues.label} value={places.length} caption={fill(p.stats.venues.caption, { n: places.filter((r) => !r.place!.pending).length })} />}
          <Stat label={p.stats.items.label} value={s.items} caption={fill(p.stats.items.caption, { n: s.kinds })} />
          <Stat label={p.stats.pastimes.label} value={s.pastimes} caption={fill(p.stats.pastimes.caption, { n: s.pastimeRooms })} />
          <Stat label={p.stats.needs.label} value={s.needs} caption={fill(p.stats.needs.caption, { n: s.needRooms })} />
        </dl>
      </div>

      <div className="grid gap-6 rounded-[22px] bg-card/30 p-5 ring-1 ring-inset ring-border/70 lg:grid-cols-[minmax(0,1fr)_260px] lg:p-6">
        <div className="min-w-0">
          <Plan lang={lang} p={p} active={active} onActive={setHover} onOpen={open} data={data} station={station} />
        </div>
        <aside className="flex min-w-0 flex-col gap-5">
          <ul data-plan-legend className="space-y-3.5">
            {groups.map((g) => (
              <li key={g.purpose} data-legend={g.purpose} data-count={g.rooms.length} className="flex items-start gap-3">
                <span className={cn("mt-[5px] size-2.5 shrink-0", TONE[g.purpose].swatch)} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="flex items-baseline gap-2 text-[13.5px] font-semibold text-foreground">
                    {p.purposes[g.purpose].title}
                    <span className="text-[12px] font-medium text-foreground/40 tabular-nums">{g.rooms.length}</span>
                  </p>
                  <p className="text-[12px] leading-5 text-muted-foreground">{p.purposes[g.purpose].body}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="min-h-[236px] flex-1">
            <Inspector r={shown} lang={lang} p={p} role={shown ? placeRole(shown, lang, p, roles) : ""} />
          </div>
        </aside>
      </div>

      <div data-rooms className="space-y-10">
        {groups.map((g) => (
          <div key={g.purpose} data-room-group={g.purpose} className="space-y-4">
            <div className="flex items-baseline gap-3 border-b border-border/60 pb-3">
              <span className={cn("size-2 shrink-0 self-center", TONE[g.purpose].swatch)} aria-hidden="true" />
              <h4 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{p.purposes[g.purpose].title}</h4>
              <span className="text-[12.5px] text-foreground/40 tabular-nums">{g.rooms.length}</span>
              <span className="ml-auto hidden text-[12.5px] text-muted-foreground sm:block">{p.purposes[g.purpose].body}</span>
            </div>
            <div className="gap-4 md:columns-2">
              {g.rooms.map((r) => (
                <RoomCard key={r.key} r={r} lang={lang} p={p} role={placeRole(r, lang, p, roles)} on={active === r.key} onActive={setHover} data={data} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
