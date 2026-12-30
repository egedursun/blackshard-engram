import * as THREE from "three";
import { coolerShown } from "./kamp/drink";
import { COOLER_DRINK } from "../../station/kamp/stock";
import { DRINK_MOVES } from "./kamp/drink";
import { HAMMOCK_MOVES, hammockFx } from "./kamp/hammock";
import { TENT_MOVES, tentFx } from "./kamp/tent";
import type { Allow, FxState, Kit, Live } from "./types";
import { KAMP_DIMS as D } from "../../station/kamp/dims";
import { FISH_MOVE, FISH_MOVES } from "./kamp/fish";
import "../../fx/props/kamp";
import { FIRE_KITS } from "./kamp/fire-kits";
import { FORK_KIND, LID_KIND, ROD_KIND, TONGS_KIND } from "../../fx/props/kamp-meals";
import { GRILL_MOVES, grillMealOf } from "./kamp/grill";

// The camp's moves (anim/kits/kamp/) and the camp pieces they use. A piece's fx follows the play that uses it: the
// cooler's lid and the stock in it (the drink's container in its slot, the cup on its hook) as the engram takes and
// puts them back; the grill shelf's tongs, forks and plates and the rack's rod while a meal has them in hand.

const GRILL_PLATES = 4;

// A piece of stock the engram has in hand: the play draws it (held), so the piece in place is hidden once the drawing
// is wholly in (a hand-over crosses the two over the same place, so neither ever shows twice).
function inHand(st: FxState, test: (kind: string) => boolean): boolean {
  return !!st.actor?.held.some((h) => test(h.kind) && h.opacity >= 0.999);
}

function coolerFx(live: Live) {
  const lid = live.part("kamp_cooler.lid");
  const slots = live.parts("kamp_cooler.slot.");
  const cups = live.parts("kamp_cooler.cup.");
  const top = live.part(`kamp_cooler.plate.${D.cooler.plates - 1}`);
  return (st: FxState) => {
    // A grill meal owns the lid: the play draws it (and the plate in the slot under it) in every frame, so the hinge
    // lid stays shut here and is hidden while the drawn one is wholly in. The drink's lid is turned below.
    const meal = grillMealOf(st.move) !== null && st.phase !== "idle";
    const drawn = meal && inHand(st, (k) => k === LID_KIND);
    if (lid) lid.visible = !drawn;
    if (top) top.visible = !drawn;
    const shown = coolerShown(st);
    const move = st.move ?? "";
    const used = move.slice(move.indexOf(".") + 1);
    if (lid) lid.rotation.x = meal ? 0 : -(shown?.lid ?? 0);
    for (const s of slots) {
      const slot = s.name.slice("kamp_cooler.slot.".length);
      s.visible = !shown || shown.slot >= 0.5 || !slotTaken(slot, used);
      // An open vessel's drink: the drink in play's colour, as deep as it is left.
      const drink = s.getObjectByName(COOLER_DRINK) as THREE.Mesh | undefined;
      if (drink) {
        const d = slotTaken(slot, used) ? drinkOf(st.move ?? "") : null;
        tintStock(drink, d?.b.colour ?? null, slot === "jug" ? (shown?.jug ?? 1) : 1);
      }
    }
    for (const c of cups) c.visible = !shown || shown.cup >= 0.5 || !c.name.endsWith(".0");
  };
}

// The stock drink in an open vessel: its colour (null: the one it was built with) and its depth, `left` of full, on
// the vessel's floor.
function tintStock(m: THREE.Mesh, colour: string | null, left: number): void {
  const mat = m.material as THREE.MeshStandardMaterial;
  if (m.userData.colour === undefined) m.userData.colour = `#${mat.color.getHexString()}`;
  if (m.userData.y === undefined) m.userData.y = m.position.y;
  const want = colour ?? (m.userData.colour as string);
  if (m.userData.tint !== want) {
    mat.color.set(want);
    m.userData.tint = want;
  }
  const h = (m.geometry as THREE.BoxGeometry).parameters.height;
  const k = Math.max(0.01, left);
  m.scale.y = k;
  m.position.y = (m.userData.y as number) - (h * (1 - k)) / 2;
}

// Which slot a drink's container stands in (geo.containerOf on the drink's preparation).
import { drinkOf } from "./kamp/drink";
function slotTaken(slot: string, id: string): boolean {
  const d = drinkOf(`kamp_drink.${id}`);
  return !!d && d.c === slot;
}

// The grill's side shelf: the tongs, the camp forks in their tin and the top tin plate of the stack, each hidden while
// it is in the hand (the trout's plate comes off the stack; a grill meal's plate comes from the cooler).
function grillFx(live: Live) {
  const tongs = live.part("kamp_grill.tongs");
  const fork = live.part("kamp_grill.fork.0");
  const plate = live.part(`kamp_grill.plate.${GRILL_PLATES - 1}`);
  return (st: FxState) => {
    if (tongs) tongs.visible = !inHand(st, (k) => k === TONGS_KIND);
    if (fork) fork.visible = !inHand(st, (k) => k === FORK_KIND || k.startsWith(`${FORK_KIND}.`));
    if (plate) plate.visible = !(st.move === FISH_MOVE && inHand(st, (k) => k === "kamp.plate"));
  };
}

// The rod rack on the fishing deck: the rod (its float and line with it) hidden while it is in the hands.
function rackFx(live: Live) {
  const tackle = ["rod", "float", "line", "hook"].map((n) => live.part(`kamp_fishing.${n}`));
  return (st: FxState) => {
    const out = inHand(st, (k) => k === ROD_KIND);
    for (const p of tackle) if (p) p.visible = !out;
  };
}

export const KAMP_KITS: Kit[] = [
  { kind: "kamp_chair", moves: [...DRINK_MOVES, ...GRILL_MOVES] },
  { kind: "kamp_cooler", moves: [], fx: coolerFx },
  { kind: "kamp_grill", moves: [], fx: grillFx },
  { kind: "kamp_fishing", moves: [...FISH_MOVES], fx: rackFx },
  { kind: "kamp_hammock", moves: [...HAMMOCK_MOVES], fx: hammockFx },
  { kind: "kamp_tent", moves: [...TENT_MOVES], fx: tentFx },
  ...FIRE_KITS,
];

// The camp chair's seat is a canvas sling: a sitting body sinks a little into it, as a café chair's cushion yields,
// so hips and thighs resting on the sling are its contact, not a clip (every move seated on a camp chair).
export const SLING: Allow = { body: /^(hips|thigh\.[LR])$/, part: /^chair\.(seat|seam)$/ };
for (const m of KAMP_KITS.flatMap((k) => k.moves)) if (m.item === "kamp_chair" && !m.allow?.includes(SLING)) m.allow = [...(m.allow ?? []), SLING];

export const KITS: Kit[] = KAMP_KITS;
