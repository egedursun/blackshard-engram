import type { Box } from "../house";
import kinds from "../protocol/kinds.json";
import { station as live, type Station } from "./layout";
import { decorKind } from "./decor-names";
import { VENUE_ITEMS } from "./venue-items";

// What the house map panel draws of the station: outline, roads with their street furniture, venues with their gates,
// walls and furniture (and the placeholder of what is still to come), and the airlock. Furniture is every item, decor
// piece, bed end curb and stretch of lagoon the world draws there, given to the section whose floor holds its centre, else to the venue, else to
// the street.
export type StationPlan = {
  hull: Box;
  // The house with its outer deck: where the station's floor meets it, behind the glass parapet.
  houseBlock: Box;
  deck: Box[];
  paving: Box[];
  street: Box[];
  // Marks over the street furniture so the landscape reads on the map: the crown of every specimen tree and every lamp.
  marks: { box: Box; kind: "tree" | "lamp" }[];
  venues: ({ id: string; box: Box; gates: Box[]; pending: boolean; items: Box[]; walls: Box[]; sections: ({ id: string; box: Box; pending: boolean; items: Box[] } & PlaceKinds)[] } & PlaceKinds)[];
  airlock: Box;
  // The open ground between the venues, each a place on the plan as a room is: every road (the layout's bands), every
  // crossroads (its plazas) and the airlock, with the street furniture and planting standing on it.
  streets: ({ id: string; kind: "road" | "crossing" | "airlock"; box: Box; items: Box[] } & PlaceKinds)[];
};

// What a venue or section holds and offers, read from the station data and the server's kinds table: everything its
// silhouettes draw, by kind (items by their item kind, decor pieces as "decor:<name>", see decor-names.ts), and the
// needs and pastimes the server offers there: those whose item has a copy in it, and those whose moves its items'
// venue kit plays (a café table's "kafe_" moves, say).
export type PlaceKinds = { kinds: { kind: string; count: number }[]; needs: string[]; pastimes: string[] };

type Kind = { name: string; table: string; item: string; moves: string[] };
const TABLE = (kinds as { kinds: Kind[] }).kinds;

function placeKinds(things: string[]): PlaceKinds {
  const items = things.filter((k) => !k.startsWith("decor:"));
  const out: { kind: string; count: number }[] = [];
  for (const k of things) {
    const f = out.find((x) => x.kind === k);
    if (f) f.count++;
    else out.push({ kind: k, count: 1 });
  }
  const kits = [...new Set(items.map((k) => VENUE_ITEMS[k]).filter(Boolean))];
  const plays = (k: Kind) => items.includes(k.item) || k.moves.some((m) => kits.some((kit) => new RegExp(`(^|\\.)${kit}_`).test(m)));
  return { kinds: out, needs: TABLE.filter((k) => k.table === "need" && plays(k)).map((k) => k.name), pastimes: TABLE.filter((k) => k.table === "pastime" && plays(k)).map((k) => k.name) };
}

// Street pieces that get a mark: specimen trees (a crown) and lamps (a dot); sizes in metres.
const TREE = /^istasyon ornek agaci:/;
const LAMP = /^istasyon (yakinda )?lambasi$/;
const MARK = { crown: 1.9, lamp: 0.35 };

// The feature kinds the plan draws as furniture: the water cut into the station deck and the pool steps' rails.
export const PLAN_FEATURES = ["hole", "rails"];

const holds = (b: Box, p: Box) => {
  const cx = (p[0] + p[2]) / 2;
  const cy = (p[1] + p[3]) / 2;
  return cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3];
};

export function stationPlan(station: Station = live): StationPlan {
  // Bed end curbs are drawn with the beds they close, the beach lagoon's edge with the furniture it bounds, and the beach's
  // two holes in the deck (the pool's shell, the lagoon) and the pool steps' rails on the coping as furniture too.
  const features = (station as unknown as { features?: { kind: string; box: Box }[] }).features ?? [];
  const furniture = [
    ...station.items.map((i) => i.box),
    ...station.obstacles.map((o) => o.box),
    ...station.walls.filter((w) => w.kind === "verge" || w.kind === "water").map((w) => w.box),
    ...features.filter((f) => PLAN_FEATURES.includes(f.kind)).map((f) => f.box),
  ];
  const taken = new Set<number>();
  const claim = (b: Box) =>
    furniture.flatMap((f, k) => {
      if (taken.has(k) || !holds(b, f)) return [];
      taken.add(k);
      return [f];
    });
  const things = [...station.items.map((i) => ({ kind: i.item, box: i.box })), ...station.obstacles.map((o) => ({ kind: `decor:${decorKind(o.name)}`, box: o.box }))];
  const kept = new Set<number>();
  const claimKinds = (b: Box) =>
    things.flatMap((t, k) => {
      if (kept.has(k) || !holds(b, t.box)) return [];
      kept.add(k);
      return [t.kind];
    });
  const venues = station.venues.map((v) => {
    const sections = v.sections.map((s) => ({ id: s.id, box: s.box, pending: s.pending, items: claim(s.box), ...placeKinds(claimKinds(s.box)) }));
    return { id: v.id, box: v.box, gates: v.gates.map((g) => g.box), pending: v.pending, items: claim(v.box), walls: station.walls.filter((w) => w.kind === "building" && w.venue === v.id).map((w) => w.box), sections, ...placeKinds(claimKinds(v.box)) };
  });
  // The airlock: its glazed bridge with the side rails along it.
  const airlock = station.walls.filter((w) => w.kind === "bridge").reduce<Box>((b, w) => [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])], station.airlock.bridge);
  // The crossroads first (they lie where two roads meet), then the airlock, then the roads: each claims what stands on it.
  const open: { id: string; kind: "road" | "crossing" | "airlock"; box: Box }[] = [
    ...station.plazas.map((box, i) => ({ id: station.plazas.length > 1 ? `kavsak-${i + 1}` : "kavsak", kind: "crossing" as const, box })),
    { id: "airlock", kind: "airlock" as const, box: airlock },
    ...station.bands.map((b) => ({ id: b.id, kind: "road" as const, box: b.box })),
  ];
  const streets = open.map((o) => ({ ...o, items: claim(o.box), ...placeKinds(claimKinds(o.box)) }));
  return {
    hull: station.hull,
    houseBlock: station.house_block,
    deck: station.deck,
    paving: [...station.paving, ...station.plazas],
    street: furniture.filter((_, k) => !taken.has(k)),
    marks: station.obstacles.flatMap((o) => {
      const kind = TREE.test(o.name) ? "tree" : LAMP.test(o.name) ? "lamp" : null;
      if (!kind) return [];
      const [cx, cy] = [(o.box[0] + o.box[2]) / 2, (o.box[1] + o.box[3]) / 2];
      const r = kind === "tree" ? MARK.crown / 2 : MARK.lamp / 2;
      return [{ box: [cx - r, cy - r, cx + r, cy + r] as Box, kind }];
    }),
    venues,
    airlock,
    streets,
  };
}
