import { VENUE_SCENES, type VenueLayer } from "../venues";
import type { Venue } from "../layout";
import { buildPlaj } from "./scene";
import { buildPlajBuffet } from "./buffet";
import { buildPlajStock } from "./stock";
import { PLAJ_CLOCK } from "../../anim/kits/plaj/states";

// Yapay plaj's scene in its footprint: the beach itself (scene.ts: the horizon, the pool, the lagoon, the sand and
// everything standing on it), the buffet's robot (buffet.ts) and the movable stock the moves take and put back, with
// the sandcastle (stock.ts), from what scripts/venues/plaj*.mjs wrote into the station layout for this venue.
export function plajScene(v: Venue, options: { reducedMotion?: boolean } = {}): VenueLayer {
  const scene = buildPlaj(v, options);
  const buffet = buildPlajBuffet(v, options);
  const stock = buildPlajStock(v);
  scene.group.add(buffet.group, stock.group);
  return {
    group: scene.group,
    update: (time, dt, actors) => {
      scene.update(time, dt, actors);
      buffet.update(time, dt, actors);
      stock.update(time, dt, actors);
      // Once per frame, after every part has read it: the beach items' clock is fresh again only when an item writes it
      // next frame (anim/kits/plaj/states.ts).
      PLAJ_CLOCK.now++;
    },
    moving: (seen) => [scene.moving(seen), buffet.moving(seen), stock.moving(seen)].some(Boolean),
    listen: (audio, bank) => {
      scene.listen(audio, bank);
      buffet.listen(audio, bank);
      stock.listen(audio, bank);
    },
    roots: () => buffet.roots(),
    sky: (i) => {
      scene.sky?.(i);
      buffet.sky?.(i);
    },
  };
}

VENUE_SCENES.plaj = (v) => plajScene(v, { reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches });
