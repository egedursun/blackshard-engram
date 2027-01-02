import { EK_B, IN_PLACE } from "../anim/ekb";
import { DOOR_SIDE, house, type Box, type HouseRoom, type HouseSpace, type Side } from "../house";
import { baseId } from "../names";
import type { PlaceKinds, StationPlan } from "../station/plan";

export const LIFE_RULES: readonly (readonly [activity: string, need: string, item: string])[] = [
  ["eat", "hunger", "synthesizer_food"],
  ["drink", "thirst", "synthesizer_food"],
  ["sleep", "sleep", "bed"],
  ["shower", "hygiene", "shower"],
  ["brush", "oral", "washbasin"],
  ["toilet", "toilet", "toilet"],
  ["exercise", "movement", ""],
];

export const EXERCISE_RULES: readonly (readonly [exercise: string, item: string])[] = [
  ["pull_up", "pull_up_bar"],
  ["weights", "weight_bench"],
  ["jump_rope", "jump_rope"],
  ["punch_bag", "punch_bag"],
  ["treadmill", "treadmill"],
  ["park_run", "park_track"],
  ["park_pull_up", "park_pull_up_bar"],
  ["park_dips", "park_parallel_bars"],
  ["park_stretch", "park_stretch"],
  ["plaj_swim", "plaj_lane"],
];

export const NAP_SEATS: readonly string[] = ["sofa", "armchair", "swivel_chair", "hanging_chair", "window_seat"];

export const STAGED_RULES: readonly (readonly [activity: string, item: string])[] = [
  ["board_game", "chess_table"],
  ["go_game", "go_table"],
  ["never_game", "bar_counter"],
  ["darts_game", "dartboard"],
  ["pool_game", "pool_table"],
  ["bowling_game", "bowling_lane"],
  ["archery_game", "bow_rack"],
  ["pong_game", "beer_pong_table"],
];

export const MEAL_SPOTS: readonly string[] = ["studio_stove"];

export const SPOT_RULES: readonly (readonly [activity: string, item: string])[] = [
  ["listen_music", "record_shelf"],
  ["wardrobe", "changing_cabin"],
];

export const ASKED_RULES: readonly (readonly [activity: string, item: string])[] = [["nap", NAP_SEATS[0]]];

export const LEISURE_RULES: readonly (readonly [activity: string, item: string])[] = [
  ["coffee", "coffee_machine"],
  ["snack", "fridge"],
  ["fruit", "kitchen_island"],
  ["lounge", "sofa"],
  ["spin", "swivel_chair"],
  ["puzzle", "coffee_table"],
  ["listen_music", "music_player"],
  ["stargaze", "glass_wall"],
  ["plants", "plant_wall"],
  ["handheld", "armchair"],
  ["read", "bookshelf"],
  ["wine", "wine_corner"],
  ["bar", "bar_counter"],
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
  ["view_sculpture", "sculpture"],
  ["window_seat", "window_seat"],
  ["bench", "bench"],
  ["console", "console"],
  ["planter", "planter"],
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
  ["pool", "pool_table"],
  ["darts", "dartboard"],
  ["foosball", "foosball_table"],
  ["table_tennis", "ping_pong_table"],
  ["arcade", "arcade_cabinet"],
  ["pinball", "pinball_machine"],
  ["go", "go_table"],
  ["knitting", "craft_table"],
  ["sewing", "craft_table"],
  ["jewellery", "craft_table"],
  ["calligraphy", "craft_table"],
  ["origami", "craft_table"],
  ["pottery", "pottery_wheel"],
  ["scale_model", "workbench"],
  ["wood_carving", "workbench"],
  ["painting", "easel"],
  ["run_model_train", "train_table"],
  ["jigsaw", "puzzle_table"],
  ["block_building", "puzzle_table"],
  ["juggling", "juggling_spot"],
  ["yoga", "yoga_mat"],
  ["meditation", "meditation_cushion"],
  ["film", "cinema_seat"],
  ["series", "cinema_seat"],
  ["documentary", "cinema_seat"],
  ["popcorn", "popcorn_machine"],
  ["water_plants", "plant_bed"],
  ["prune", "plant_bed"],
  ["sow", "plant_bed"],
  ["repot", "plant_bed"],
  ["harvest", "plant_bed"],
  ["pick_flowers", "plant_bed"],
  ["gauges", "control_console"],
  ["plant_walk", "water_recycler"],
  ["dance", "dance_mark"],
  ["dance_practice", "ballet_barre"],
  ["karaoke", "karaoke_stage"],
  ["swim", "swimming_pool"],
  ["poolside", "pool_lounger"],
  ["sauna", "sauna"],
  ["steam_room", "steam_room"],
  ["jacuzzi", "jacuzzi"],
  ["massage", "massage_table"],
  ["park_walk", "park_trail"],
  ["park_bench", "park_bench"],
  ["park_lawn", "park_lawn"],
  ["park_sketch", "park_bench"],
  ["park_yoga", "park_mat"],
  ["park_meditation", "park_mat"],
  ["park_listen_music", "park_bench"],
  ["park_pond", "park_jetty"],
  ["galeri_view_artwork", "galeri_artwork"],
  ["galeri_view_own_drawing", "galeri_drawing"],
  ["galeri_view_sculpture", "galeri_sculpture"],
  ["galeri_sit_bench", "galeri_bench"],
  ["galeri_sit_pool", "galeri_pool_seat"],
  ["plaj_sunbathe", "plaj_lounger"],
  ["plaj_towel", "plaj_towel"],
  ["plaj_sandcastle", "plaj_sandcastle"],
  ["plaj_sunset", "plaj_sunset_bench"],
  ["plaj_skip", "plaj_skip"],
  ["kamp_marshmallow", "kamp_chair"],
  ["kamp_guitar", "kamp_chair"],
  ["kamp_hammock", "kamp_hammock"],
];

export const CORRIDOR = "koridor";

export type Purpose = "life" | "work" | "leisure" | "soon" | "street";

export const PURPOSES: Purpose[] = ["life", "work", "leisure", "soon", "street"];

export type RoomItem = { kind: string; count: number };

// A station venue or section on the plan: the venue's id, the section's (if any), whether it is open yet, and what it
// draws (its outline, furniture silhouettes and its walls inside it).
// A place on the station: a venue, a section of one, the rest of a venue around its sections (the café street between
// its café, restaurant and bar), or the open ground between them (street: a road, a crossroads or the airlock).
// label: where its name sits, when not at the middle of its box (a venue's rest, around its sections).
export type PlaceFacts = { venue: string; section: string | null; street: { id: string; kind: "road" | "crossing" | "airlock" } | null; pending: boolean; box: Box; silhouettes: Box[]; walls: Box[]; label?: { x: number; y: number; w: number; h: number } };

// The middle of the largest empty cell of a box around the boxes inside it, on the grid their edges make.
export function freeSpot(box: Box, inside: Box[]): { x: number; y: number; w: number; h: number } {
  const xs = [...new Set([box[0], box[2], ...inside.flatMap((b) => [b[0], b[2]])])].filter((x) => x >= box[0] && x <= box[2]).sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...inside.flatMap((b) => [b[1], b[3]])])].filter((y) => y >= box[1] && y <= box[3]).sort((a, b) => a - b);
  let best = { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, w: box[2] - box[0], h: box[3] - box[1], area: -1 };
  for (let i = 0; i + 1 < xs.length; i++)
    for (let j = 0; j + 1 < ys.length; j++) {
      const [cx, cy] = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
      if (inside.some((b) => cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3])) continue;
      const area = Math.min(xs[i + 1] - xs[i], ys[j + 1] - ys[j]);
      if (area > best.area) best = { x: cx, y: cy, w: xs[i + 1] - xs[i], h: ys[j + 1] - ys[j], area };
    }
  return { x: best.x, y: best.y, w: best.w, h: best.h };
}

export type RoomFacts = {
  key: string;
  rect: HouseRoom | null;
  place?: PlaceFacts;
  items: RoomItem[];
  placed: number;
  needs: string[];
  pastimes: string[];
  tools: string[];
  purpose: Purpose;
};

// Everything the About plan, its legend, its stats and the room cards show is derived from this data, passed in, so a
// change to the house layout changes the plan and nothing in the panel can say otherwise.
export type HouseData = typeof house;

function itemsOf(key: string, h: HouseData): RoomItem[] {
  const out: RoomItem[] = [];
  for (const i of h.items) {
    if (i.room !== key) continue;
    const found = out.find((x) => x.kind === i.item);
    if (found) found.count++;
    else out.push({ kind: i.item, count: 1 });
  }
  return out;
}

function needsOf(kinds: Set<string>): string[] {
  return LIFE_RULES.filter(([a, , item]) => (item ? [item, ...(a === "eat" ? MEAL_SPOTS : [])] : EXERCISE_RULES.map(([, e]) => e)).some((k) => kinds.has(k))).map(([, need]) => need);
}

function pastimesOf(kinds: Set<string>): string[] {
  const out = LEISURE_RULES.filter(([, item]) => kinds.has(item)).map(([a]) => a);
  for (const [a, item] of SPOT_RULES) if (kinds.has(item) && !out.includes(a)) out.push(a);
  for (const [a] of ASKED_RULES) if (NAP_SEATS.some((s) => kinds.has(s))) out.push(a);
  for (const [a, item] of STAGED_RULES) if (kinds.has(item)) out.push(a);
  return out;
}

function toolsOf(kinds: string[]): string[] {
  const out: string[] = [];
  for (const kind of kinds)
    for (const l of EK_B) {
      if (l.group !== "tool" || l.item !== kind || l.item === IN_PLACE) continue;
      const id = baseId(l.id);
      if (!out.includes(id)) out.push(id);
    }
  return out;
}

function purposeOf(f: Pick<RoomFacts, "needs" | "tools" | "pastimes">): Purpose {
  if (f.needs.length) return "life";
  if (f.tools.length) return "work";
  if (f.pastimes.length) return "leisure";
  return "soon";
}

export function roomFacts(h: HouseData = house): RoomFacts[] {
  const keys = Object.keys(h.rooms);
  for (const i of h.items) if (!keys.includes(i.room)) keys.push(i.room);
  return keys.map((key) => {
    const items = itemsOf(key, h);
    const kinds = new Set(items.map((i) => i.kind));
    const facts = { needs: needsOf(kinds), pastimes: pastimesOf(kinds), tools: toolsOf(items.map((i) => i.kind)) };
    return { key, rect: h.rooms[key] ?? null, items, placed: items.reduce((a, i) => a + i.count, 0), ...facts, purpose: purposeOf(facts) };
  });
}

export const ROOM_FACTS = roomFacts();

// The station's venues and sections as places on the plan, in the same shape as the house's rooms, so the plan, the
// side panel, the cards, the legend and the stats treat them the same way. A venue split into sections shows its
// sections; one that is not shows itself. Keys are "venue" or "venue/section", which no house room uses.
export function stationFacts(plan: StationPlan | null): RoomFacts[] {
  if (!plan) return [];
  const out: RoomFacts[] = [];
  const add = (key: string, venue: string, section: string | null, pending: boolean, box: Box, silhouettes: Box[], k: PlaceKinds, street: PlaceFacts["street"] = null, label?: PlaceFacts["label"]) => {
    // A venue lists everything its silhouettes draw, the placeholder of one still to come included; only what it offers
    // waits until it opens.
    const items = k.kinds;
    // The same rules a room's needs and pastimes come from, applied to its items, joined with what the server's kinds
    // table offers there. The table names a need by its activity (eat); the plan names it by the need (hunger).
    const kinds = new Set(items.filter((i) => !i.kind.startsWith("decor:")).map((i) => i.kind));
    const needs = pending ? [] : [...new Set([...k.needs.map((act) => LIFE_RULES.find(([x]) => x === act)?.[1] ?? act), ...needsOf(kinds)])];
    const pastimes = pending ? [] : [...new Set([...k.pastimes, ...pastimesOf(kinds)])];
    const walls = (plan.venues.find((v) => v.id === venue)?.walls ?? []).filter((w) => (w[0] + w[2]) / 2 >= box[0] && (w[0] + w[2]) / 2 <= box[2] && (w[1] + w[3]) / 2 >= box[1] && (w[1] + w[3]) / 2 <= box[3]);
    const inner = section === null && !street ? (plan.venues.find((v) => v.id === venue)?.sections ?? []).map((x) => x.box) : [];
    const own = inner.length ? walls.filter((w) => !inner.some((b) => (w[0] + w[2]) / 2 >= b[0] && (w[0] + w[2]) / 2 <= b[2] && (w[1] + w[3]) / 2 >= b[1] && (w[1] + w[3]) / 2 <= b[3])) : walls;
    out.push({ key, rect: { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] } as HouseRoom, place: { venue, section, street, pending, box, silhouettes, walls: own, label }, items, placed: items.reduce((a, i) => a + i.count, 0), needs, pastimes, tools: [], purpose: street ? "street" : pending ? "soon" : "leisure" });
  };
  for (const v of plan.venues) {
    // A venue with sections is a place too: the ground around them (the café street, the gallery's paths), named by
    // the venue and labelled in its largest empty stretch.
    add(v.id, v.id, null, v.pending, v.box, v.items, v, null, v.sections.length ? freeSpot(v.box, v.sections.map((x) => x.box)) : undefined);
    for (const s of v.sections) add(`${v.id}/${s.id}`, v.id, s.id, v.pending || s.pending, s.box, s.items, s);
  }
  for (const st of plan.streets) add(`yol/${st.id}`, "", null, false, st.box, st.items, st, { id: st.id, kind: st.kind });
  return out;
}

// A number with the Turkish third-person possessive ("7'si", "6'sı", "3'ü"), read from how the number is said: the
// suffix follows the last word's last vowel, with "s" after a vowel.
const TR_LAST = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TR_TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
export function trPossessive(n: number): string {
  const word = n === 0 ? "sıfır" : n % 10 ? TR_LAST[n % 10] : n % 100 ? TR_TENS[(n % 100) / 10] : n % 1000 ? "yüz" : "bin";
  const vowel = [...word].reverse().find((c) => "aeıioöuü".includes(c)) ?? "e";
  const v = ({ a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" } as Record<string, string>)[vowel];
  return `${n}'${"aeıioöuü".includes(word[word.length - 1]) ? "s" : ""}${v}`;
}

// The station's venues as the owner names them: a section of a venue is a venue of its own when its id is its own name
// (Kafe sokak's kafe, restoran and bar), and a part of its venue when its id carries the venue's (the gallery's
// galeri_salon, galeri_havuz and galeri_bahce); a venue with no sections of its own is one venue.
export function ownedVenues(plan: StationPlan | null): { id: string; open: boolean }[] {
  if (!plan) return [];
  return plan.venues.flatMap((v) => {
    const own = v.sections.filter((x) => !x.id.startsWith(`${v.id}_`));
    return own.length ? own.map((x) => ({ id: x.id, open: !v.pending && !x.pending })) : [{ id: v.id, open: !v.pending }];
  });
}

// The station's items (furniture with an item kind, not decor), counted from the places that list them.
export function stationItems(places: RoomFacts[]): number {
  return places.reduce((a, r) => a + r.items.filter((i) => !i.kind.startsWith("decor:")).reduce((b, i) => b + i.count, 0), 0);
}

export function byPurpose(list: RoomFacts[] = ROOM_FACTS): { purpose: Purpose; rooms: RoomFacts[] }[] {
  return PURPOSES.map((purpose) => ({ purpose, rooms: list.filter((r) => r.purpose === purpose) })).filter((g) => g.rooms.length > 0);
}

export type HouseStats = { rooms: number; items: number; kinds: number; pastimes: number; needs: number; pastimeRooms: number; needRooms: number };

export function houseStats(h: HouseData = house, facts: RoomFacts[] = roomFacts(h)): HouseStats {
  return {
    rooms: Object.keys(h.rooms).length,
    items: h.items.length,
    kinds: new Set(h.items.map((i) => i.item)).size,
    pastimes: LEISURE_RULES.length + ASKED_RULES.length,
    needs: LIFE_RULES.length,
    pastimeRooms: facts.filter((r) => r.pastimes.length > 0).length,
    needRooms: facts.filter((r) => r.needs.length > 0).length,
  };
}

export const HOUSE_STATS = houseStats(house, ROOM_FACTS);

export type PlanData = { house: HouseData; facts: RoomFacts[]; stats: HouseStats };

export function planData(h: HouseData = house): PlanData {
  const facts = roomFacts(h);
  return { house: h, facts, stats: houseStats(h, facts) };
}

export const PLAN_DATA: PlanData = { house, facts: ROOM_FACTS, stats: HOUSE_STATS };

export type Segment = { x1: number; y1: number; x2: number; y2: number };

export function bounds(h: HouseData = house): Box {
  let b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of h.walls) b = [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])];
  return b;
}

export function doorsOf(key: string, h: HouseData = house): Segment[] {
  const r = h.rooms[key];
  if (!r) return [];
  return h.doors
    .filter((d) => d.room === key)
    .map((d) => {
      const side = DOOR_SIDE[d.side];
      if (side === "top") return { x1: d.a, y1: r.y, x2: d.b, y2: r.y };
      if (side === "bottom") return { x1: d.a, y1: r.y + r.h, x2: d.b, y2: r.y + r.h };
      if (side === "left") return { x1: r.x, y1: d.a, x2: r.x, y2: d.b };
      return { x1: r.x + r.w, y1: d.a, x2: r.x + r.w, y2: d.b };
    });
}

function gaps(from: number, to: number, cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let at = from;
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (a > at) out.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out;
}

export function outlineOf(key: string, h: HouseData = house): Segment[] {
  const r = h.rooms[key];
  if (!r) return [];
  const cuts = (side: Side): [number, number][] => h.doors.filter((d) => d.room === key && DOOR_SIDE[d.side] === side).map((d) => [d.a, d.b]);
  const [x0, y0, x1, y1] = [r.x, r.y, r.x + r.w, r.y + r.h];
  return [
    ...gaps(x0, x1, cuts("top")).map(([a, b]) => ({ x1: a, y1: y0, x2: b, y2: y0 })),
    ...gaps(x0, x1, cuts("bottom")).map(([a, b]) => ({ x1: a, y1: y1, x2: b, y2: y1 })),
    ...gaps(y0, y1, cuts("left")).map(([a, b]) => ({ x1: x0, y1: a, x2: x0, y2: b })),
    ...gaps(y0, y1, cuts("right")).map(([a, b]) => ({ x1: x1, y1: a, x2: x1, y2: b })),
  ];
}

export function windowsOf(b: Box = bounds(), h: HouseData = house): Segment[] {
  const at: Record<Side, (a: number, z: number) => Segment> = {
    top: (a, z) => ({ x1: a, y1: b[1], x2: z, y2: b[1] }),
    bottom: (a, z) => ({ x1: a, y1: b[3], x2: z, y2: b[3] }),
    left: (a, z) => ({ x1: b[0], y1: a, x2: b[0], y2: z }),
    right: (a, z) => ({ x1: b[2], y1: a, x2: b[2], y2: z }),
  };
  return h.windows.map((w) => at[w.side](w.a, w.b));
}

export function itemBoxes(key?: string, h: HouseData = house): Box[] {
  return h.items.filter((i) => !key || i.room === key).map((i) => i.box);
}

// Every piece of furniture the world draws in a room, as the plan's silhouettes: its items and its decor. Decor carries
// no room, so it belongs to the room whose floor holds its centre; what no room holds stands in the corridor.
const decorRooms = new WeakMap<HouseData, string[]>();
function decorRoomsOf(h: HouseData): string[] {
  let out = decorRooms.get(h);
  if (!out) {
    const rooms = Object.entries(h.rooms);
    out = h.obstacles.map((o) => {
      const cx = (o.box[0] + o.box[2]) / 2;
      const cy = (o.box[1] + o.box[3]) / 2;
      return rooms.find(([, r]) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h)?.[0] ?? CORRIDOR;
    });
    decorRooms.set(h, out);
  }
  return out;
}

export function furnitureBoxes(key: string, h: HouseData = house): Box[] {
  const rooms = decorRoomsOf(h);
  return [...itemBoxes(key, h), ...h.obstacles.filter((_, k) => rooms[k] === key).map((o) => o.box)];
}

// Walls standing inside a room (a partition that splits it, such as a lobby from its hall), which no room outline draws.
export function innerWalls(key: string, h: HouseData = house): Box[] {
  const r = h.rooms[key];
  if (!r) return [];
  const m = 0.2;
  return h.walls
    .map((w) => w.box)
    .filter((b) => {
      const cx = (b[0] + b[2]) / 2;
      const cy = (b[1] + b[3]) / 2;
      return cx > r.x + m && cx < r.x + r.w - m && cy > r.y + m && cy < r.y + r.h - m;
    });
}

export function spaceRects(h: HouseData = house): { key: string; kind: HouseSpace["kind"]; x: number; y: number; w: number; h: number }[] {
  return Object.entries(h.spaces).map(([key, r]) => ({ key, kind: r.kind, x: r.x, y: r.y, w: r.w, h: r.h }));
}

export function corridorSpot(step = 0.5, h: HouseData = house): { x: number; y: number } {
  const b = bounds(h);
  const rooms = [...Object.values(h.rooms), ...Object.values(h.spaces)];
  const things = itemBoxes(CORRIDOR, h);
  let best = { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, d: -1 };
  for (let x = b[0] + step; x < b[2]; x += step)
    for (let y = b[1] + step; y < b[3]; y += step) {
      let d = Math.min(x - b[0], b[2] - x, y - b[1], b[3] - y);
      for (const r of rooms) {
        const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
        const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
        d = Math.min(d, dx === 0 && dy === 0 ? -1 : Math.hypot(dx, dy));
      }
      for (const t of things) d = Math.min(d, Math.hypot(Math.max(t[0] - x, 0, x - t[2]), Math.max(t[1] - y, 0, y - t[3])));
      if (d > best.d) best = { x, y, d };
    }
  return { x: best.x, y: best.y };
}
