import type { FxState, Kit, Live, MoveDef } from "../types";
import { GUITAR_MOVES, guitarChestShown, guitarDef, guitarOf, supplyChestShown } from "./guitar";
import { BREW, COFFEE_MOVES, stoveShown } from "./coffee";
import { MARSH_MOVES, marshChestShown } from "./marshmallow";
import "../../../fx/props/kamp-fire";

// The fire pastimes' and the coffee's pieces: the supply chest (its lid, the kindling, the matchbox, the forks and the
// bag on its tray), the guitar chest (its lid and the guitar in its bed) and the stove table. Each piece's fx follows
// the play that uses it, so what the hand holds is missing from its place exactly while it is in the hand.

type ChestShown = { lid: number; kindling: number; box: number; fork?: number; bag?: number };

const shownBy: ((st: FxState) => ChestShown | null)[] = [
  (st) => {
    const light = guitarOf(st.move);
    return light === null ? null : supplyChestShown(st, guitarDef(light), light);
  },
  marshChestShown,
];

export function addChestSource(f: (st: FxState) => ChestShown | null): void {
  shownBy.push(f);
}

function supplyChestFx(live: Live) {
  const lid = live.part("kamp_chest.lid");
  const kindling = live.part("kamp_chest.kindling");
  const box = live.part("kamp_chest.matchbox");
  const fork = live.part("kamp_chest.fork.0");
  const bag = live.part("kamp_chest.bag");
  return (st: FxState) => {
    let s: ChestShown | null = null;
    for (const f of shownBy) s = s ?? f(st);
    if (lid) lid.rotation.x = -(s?.lid ?? 0);
    if (kindling) kindling.visible = !s || s.kindling >= 0.5;
    if (box) box.visible = !s || s.box >= 0.5;
    if (fork) fork.visible = !s || (s.fork ?? 1) >= 0.5;
    if (bag) bag.visible = !s || (s.bag ?? 1) >= 0.5;
  };
}

function guitarChestFx(live: Live) {
  const lid = live.part("kamp_guitar_chest.lid");
  const guitar = live.part("kamp_guitar_chest.guitar");
  return (st: FxState) => {
    const s = guitarChestShown(st);
    if (lid) lid.rotation.x = -(s?.lid ?? 0);
    if (guitar) guitar.visible = !s || s.guitar >= 0.5;
  };
}

// The stove table: the knob turns and the burner's flame shows while the coffee is on, the tap's lever opens, and the
// cezve, the spoon and the first cup leave their places while they are in the hand.
function stoveFx(live: Live) {
  const knob = live.part("kamp_stove.knob");
  const flame = live.part("kamp_stove.flame");
  const tap = live.part("kamp_stove.tap");
  const cezve = live.part("kamp_stove.cezve");
  const spoon = live.part("kamp_stove.spoon");
  const cup = live.part("kamp_stove.cup.0");
  return (st: FxState) => {
    const s = stoveShown(st);
    if (knob) knob.rotation.z = -(s?.knob ?? 0) * BREW.knobTurn;
    if (flame) {
      const k = s?.flame ?? 0;
      flame.visible = k > 0.01;
      flame.scale.set(1, Math.max(0.001, k), 1);
    }
    if (tap) tap.rotation.x = -(s?.tap ?? 0) * BREW.tapTurn;
    if (cezve) cezve.visible = !s || s.cezve >= 0.5;
    if (spoon) spoon.visible = !s || s.spoon >= 0.5;
    if (cup) cup.visible = !s || s.cup >= 0.5;
  };
}

export const FIRE_MOVES: MoveDef[] = [...MARSH_MOVES, ...GUITAR_MOVES, ...COFFEE_MOVES];

export const FIRE_KITS: Kit[] = [
  { kind: "kamp_chair", moves: FIRE_MOVES },
  { kind: "kamp_chest", moves: [], fx: supplyChestFx },
  { kind: "kamp_guitar_chest", moves: [], fx: guitarChestFx },
  { kind: "kamp_stove", moves: [], fx: stoveFx },
];
