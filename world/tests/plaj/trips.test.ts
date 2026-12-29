import "./fixture";
import { describe, expect, it } from "vitest";
import { READ_TRIP } from "../../src/anim/kits/plaj/lounge";
import { TOWEL_TRIP } from "../../src/anim/kits/plaj/towel";
import { CASTLE, CASTLE_TRIP } from "../../src/anim/kits/plaj/castle";
import { route, sourceOf, type TripTimes } from "../../src/anim/kits/plaj/trip";
import { copiesOf } from "../../src/anim/spots";

// Every fetching move's walk fits its fixed budget at every copy, there and back, so the move lasts the same
// everywhere and nothing hurries; the sandcastle's budget also leaves a whole piece's loop to finish after a stop.
const TRIPS: [string, TripTimes, number][] = [
  ["read.plaj_lounger", READ_TRIP, 0],
  ["plaj_towel", TOWEL_TRIP, 0],
  ["plaj_sandcastle", CASTLE_TRIP, CASTLE.loop],
];

describe("beach trips", () => {
  for (const [id, trip, spare] of TRIPS)
    it(`${id}: the walk fits the ${trip.budget} s budget at every ${trip.kind}`, () => {
      const over: string[] = [];
      for (const s of copiesOf(trip.kind)) {
        const src = sourceOf(trip, s);
        const there = route(src.stand, s.stand).seconds;
        const back = route(s.stand, src.stand).seconds;
        const worst = Math.max(there, back) + spare;
        if (worst > trip.budget) over.push(`${s.id}: ${worst.toFixed(2)} s`);
      }
      expect(over).toEqual([]);
    });
});
