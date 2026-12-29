import * as THREE from "three";
import { ITEM_MODELS } from "../../src/items/catalog";
import { loungerModel } from "../../src/items/spa/models";
import type { Size } from "../../src/items/spec";
import { PLAJ_CONTACT as C } from "../../src/station/plaj/contact";
import { useStation } from "../station-setup";

// The beach's items for the move tests. The scene part's models replace these once its branch is in (every kind it
// registers wins); until then the lounger is the spa lounger (the profile PLAJ_CONTACT names), the sunset bench a
// plain seat and back at the contact heights, and the rest empty, so the moves have their spots.
const empty = () => new THREE.Group();

function bench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(s.w, 0.05, C.bench.d * 0.8), new THREE.MeshStandardMaterial());
  seat.name = "bench.seat";
  seat.position.set(0, C.bench.seat - 0.025, -s.d * 0.1);
  g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(s.w, C.bench.back - C.bench.seat, 0.05), new THREE.MeshStandardMaterial());
  back.name = "bench.back";
  back.position.set(0, (C.bench.back + C.bench.seat) / 2, -s.d / 2 + 0.025);
  g.add(back);
  return g;
}

const STAND_INS: Record<string, (s: Size) => THREE.Group> = {
  plaj_lounger: loungerModel,
  plaj_sunset_bench: bench,
};

const KINDS = ["plaj_lane", "plaj_lounger", "plaj_towel", "plaj_sandcastle", "plaj_sunset_bench", "plaj_skip", "plaj_towel_shelf", "plaj_toy_rack", "plaj_buffet", "plaj_book_shelf"];

// Imported first by a test file (its imports are evaluated in order, before the harness registers the station), so
// the stand-ins are in before the station's placements are made.
for (const k of KINDS) if (!ITEM_MODELS[k]) ITEM_MODELS[k] = { build: STAND_INS[k] ?? empty };
useStation();

export function installPlaj(): void {
  useStation();
}
