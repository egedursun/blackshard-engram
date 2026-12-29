import type { Box } from "../house";
import { station as live, type Station } from "./layout";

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
  venues: { id: string; box: Box; gates: Box[]; pending: boolean; items: Box[]; walls: Box[]; sections: { id: string; box: Box; pending: boolean; items: Box[] }[] }[];
  airlock: Box;
};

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
  const venues = station.venues.map((v) => {
    const sections = v.sections.map((s) => ({ id: s.id, box: s.box, pending: s.pending, items: claim(s.box) }));
    return { id: v.id, box: v.box, gates: v.gates.map((g) => g.box), pending: v.pending, items: claim(v.box), walls: station.walls.filter((w) => w.kind === "building" && w.venue === v.id).map((w) => w.box), sections };
  });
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
    // The airlock: its glazed bridge with the side rails along it.
    airlock: station.walls.filter((w) => w.kind === "bridge").reduce<Box>((b, w) => [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])], station.airlock.bridge),
  };
}
