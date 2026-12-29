import type { Box } from "../house";
import { station as live, type Station } from "./layout";

// What the house map panel draws of the station: outline, roads with their street furniture, venues with their gates,
// walls and furniture (and the placeholder of what is still to come), and the airlock. Furniture is every item, decor
// piece, bed end curb and stretch of lagoon the world draws there, given to the section whose floor holds its centre, else to the venue, else to
// the street.
export type StationPlan = {
  hull: Box;
  deck: Box[];
  paving: Box[];
  street: Box[];
  venues: { id: string; box: Box; gates: Box[]; pending: boolean; items: Box[]; walls: Box[]; sections: { id: string; box: Box; pending: boolean; items: Box[] }[] }[];
  airlock: Box;
};

const holds = (b: Box, p: Box) => {
  const cx = (p[0] + p[2]) / 2;
  const cy = (p[1] + p[3]) / 2;
  return cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3];
};

export function stationPlan(station: Station = live): StationPlan {
  // Bed end curbs are drawn with the beds they close, and the beach lagoon's edge with the furniture it bounds.
  const furniture = [...station.items.map((i) => i.box), ...station.obstacles.map((o) => o.box), ...station.walls.filter((w) => w.kind === "verge" || w.kind === "water").map((w) => w.box)];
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
    deck: station.deck,
    paving: [...station.paving, ...station.plazas],
    street: furniture.filter((_, k) => !taken.has(k)),
    venues,
    airlock: station.airlock.bridge,
  };
}
