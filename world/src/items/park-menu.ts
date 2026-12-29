import { SERVED } from "./meals";

// The park buffet's thermos drinks, from the house hot drinks: brewed teas from the kettle, black filter coffee from
// the machine, and the two milk teas (chai), poured hot from a flask the world over. Left out: the espresso shot and
// the foamed milk coffees (their crema, foam and art are the drink), the iced and cold drinks, the whisked matcha latte,
// maté (drunk from its gourd), hot chocolate and hot apple juice (neither tea nor coffee). A data module, so the names
// and phrases (startup) and the buffet's moves (kits chunk) share one list.
export const THERMOS_DRINKS = ["americano", "filter_coffee", "green_tea", "earl_grey", "milk_tea", "masala_chai", "chamomile_tea", "mint_tea", "ginger_tea", "hibiscus_tea"] as const;

// The buffet's move ids and their stops, for the move list (anim/ekb.ts, at startup) and the buffet's moves (kits
// chunk): a picnic of every meal the house serves at a picnic place, a thermos of each drink above at a bench, each
// fetched from the kiosk and brought back to it.
export const PARK_PICNIC = "park_picnic.";
export const PARK_THERMOS = "park_thermos.";
const KIOSK = "park_kiosk";
export const BUFFET_LINES: { id: string; item: string }[] = [
  ...SERVED.map((m) => ({ id: `${PARK_PICNIC}${m.id}`, item: "park_picnic" })),
  ...THERMOS_DRINKS.map((id) => ({ id: `${PARK_THERMOS}${id}`, item: "park_bench" })),
];
export const BUFFET_STOPS: Record<string, string[]> = Object.fromEntries(BUFFET_LINES.map((l) => [l.id, [KIOSK, l.item, KIOSK]]));
