import { brewFx, BREW_MOVES, DRINK_MOVES, pourFx } from "./drinks/moves";
import { fridgeFx, snack } from "./salon/fridge";
import { coffee, coffeeFx, drink, synthFx } from "./salon/kitchen";
import { music, musicFx, plants, plantsFx, puzzle, puzzleFx, stargaze, stargazeFx } from "./salon/living";
import { mealMoves } from "./salon/meals";
import { eat, eatBuild, eatFx, read } from "./salon/multistop";
import { READING_MOVES, readFx } from "./salon/reading";
import { fruit, handheld, islandFx, lounge, spin, spinFx } from "./salon/seating";
import { pantryFx, snackMoves } from "./salon/snacks";
import { synthDispenseFx } from "./salon/synth";
import { tv, tvFx } from "./salon/tv";
import type { FxState, Kit, Live } from "./types";

function synthAll(live: Live) {
  const a = synthFx(live);
  const b = eatFx(live);
  const c = synthDispenseFx(live);
  const d = pourFx(live);
  return (st: FxState) => {
    a(st);
    b(st);
    c(st);
    d(st);
  };
}

function coffeeAll(live: Live) {
  const a = coffeeFx(live);
  const b = brewFx(live);
  const c = pourFx(live);
  return (st: FxState) => {
    a(st);
    b(st);
    c(st);
  };
}

export const KITS: Kit[] = [
  { kind: "synthesizer_food", moves: [eat, drink, ...mealMoves(), ...DRINK_MOVES], fx: synthAll, build: eatBuild },
  { kind: "coffee_machine", moves: [coffee, ...BREW_MOVES], fx: coffeeAll },
  { kind: "fridge", moves: [snack, ...snackMoves("fridge")], fx: fridgeFx },
  { kind: "kitchen_island", moves: [fruit, ...snackMoves("kitchen_island")], fx: islandFx },
  { kind: "pantry", moves: snackMoves("pantry"), fx: pantryFx },
  { kind: "sofa", moves: [lounge] },
  { kind: "swivel_chair", moves: [spin], fx: spinFx },
  { kind: "coffee_table", moves: [puzzle], fx: puzzleFx },
  { kind: "music_player", moves: [music], fx: musicFx },
  { kind: "glass_wall", moves: [stargaze], fx: stargazeFx },
  { kind: "plant_wall", moves: [plants], fx: plantsFx },
  { kind: "armchair", moves: [handheld] },
  { kind: "bookshelf", moves: [read], fx: readFx },
  { kind: "tv", moves: [tv], fx: tvFx },
  { kind: "reading", moves: READING_MOVES },
];
