import { coolerShown } from "./kamp/drink";
import { DRINK_MOVES } from "./kamp/drink";
import { HAMMOCK_MOVES, hammockFx } from "./kamp/hammock";
import { TENT_MOVES, tentFx } from "./kamp/tent";
import type { FxState, Kit, Live } from "./types";
import "../../fx/props/kamp";
import { FIRE_KITS } from "./kamp/fire-kits";

// The camp's moves (anim/kits/kamp/) and the camp pieces they use. A piece's fx follows the play that uses it: the
// cooler's lid and the stock in it (the drink's container in its slot, the cup on its hook) as the engram takes and
// puts them back.

function coolerFx(live: Live) {
  const lid = live.part("kamp_cooler.lid");
  const slots = live.parts("kamp_cooler.slot.");
  const cups = live.parts("kamp_cooler.cup.");
  return (st: FxState) => {
    const shown = coolerShown(st);
    const move = st.move ?? "";
    const used = move.slice(move.indexOf(".") + 1);
    if (lid) lid.rotation.x = -(shown?.lid ?? 0);
    for (const s of slots) {
      const slot = s.name.slice("kamp_cooler.slot.".length);
      s.visible = !shown || shown.slot >= 0.5 || !slotTaken(slot, used);
    }
    for (const c of cups) c.visible = !shown || shown.cup >= 0.5 || !c.name.endsWith(".0");
  };
}

// Which slot a drink's container stands in (geo.containerOf on the drink's preparation).
import { drinkOf } from "./kamp/drink";
function slotTaken(slot: string, id: string): boolean {
  const d = drinkOf(`kamp_drink.${id}`);
  return !!d && d.c === slot;
}

export const KAMP_KITS: Kit[] = [
  { kind: "kamp_chair", moves: [...DRINK_MOVES] },
  { kind: "kamp_cooler", moves: [], fx: coolerFx },
  { kind: "kamp_hammock", moves: [...HAMMOCK_MOVES], fx: hammockFx },
  { kind: "kamp_tent", moves: [...TENT_MOVES], fx: tentFx },
  ...FIRE_KITS,
];

export const KITS: Kit[] = KAMP_KITS;
