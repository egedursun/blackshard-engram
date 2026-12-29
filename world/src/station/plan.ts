import type { Box } from "../house";
import { station } from "./layout";

// What the house map panel draws of the station: outline, roads, venues with their gates, and the airlock.
export type StationPlan = {
  hull: Box;
  deck: Box[];
  paving: Box[];
  venues: { id: string; box: Box; gates: Box[]; pending: boolean; sections: { id: string; box: Box; pending: boolean }[] }[];
  airlock: Box;
};

export function stationPlan(): StationPlan {
  return {
    hull: station.hull,
    deck: station.deck,
    paving: [...station.paving, ...station.plazas],
    venues: station.venues.map((v) => ({ id: v.id, box: v.box, gates: v.gates.map((g) => g.box), pending: v.pending, sections: v.sections.map((s) => ({ id: s.id, box: s.box, pending: s.pending })) })),
    airlock: station.airlock.bridge,
  };
}
