import * as THREE from "three";
import { CEZVE, TERRACE_STEPS, TERRACE_TONES, cezveBody, terraceLevel } from "../../../fx/props/terrace";
import { addProps } from "../../../fx/props";
import { fillOn, radiusOn, surfaceOn } from "../../../fx/props/vessels";
import { POTS } from "../../../fx/props/vessel-round";
import { G, mat, put } from "../../../items/kit";

// The terrace cezve's coffee and the cezve held with it (the vessel library's turned pot, fx/props/vessel-round.ts
// POTS.cezve), loaded with the moves: the pot in the sand stove is built with the house (items/terrace.ts), its brew
// is drawn by the move's fx (coffee.ts), and the held pot at each level of its pour is registered here.

// The handle's far end (where a hand holds it) and the pot's lip on the far side from it (where the coffee pours), in
// the pot's own frame.
export function cezveHandleEnd(back = 0.012): [number, number, number] {
  const l = CEZVE.len - back;
  return [0, CEZVE.root[1] + Math.sin(CEZVE.rise) * l, CEZVE.root[2] + Math.cos(CEZVE.rise) * l];
}

export const CEZVE_LIP: [number, number, number] = [0, POTS.cezve.h, -(POTS.cezve.rim + 0.002)];

// The brew's foam: a thin disc on the coffee, a little inside the wall.
const FOAM = 0.003;

// The coffee in the cezve at `level` (0..1) of its fill line: the dark coffee to the line the library gives for that
// level, its foam on top; nothing when it is empty.
export function cezveBrew(o: THREE.Object3D, level: number, name = "prop.fill"): void {
  if (level <= 0.001) return;
  const d = POTS.cezve;
  const l = d.fill * level;
  put(o, G.lathe(`terrace.cezve.brew.${l.toFixed(3)}`, fillOn(d, d.waist, l), 18), mat(TERRACE_TONES.coffee, { rough: 0.3 }), [0, 0, 0], { name });
  const y = surfaceOn(d, d.waist, l);
  const r = radiusOn(d.waist, y) - 0.004;
  put(o, G.cyl(r, r, FOAM, 18), mat(TERRACE_TONES.foam, { rough: 0.6 }), [0, y + FOAM / 2 + 0.0004, 0], { name: `${name}.layer` });
}

// The cezve held with its coffee `level` (0..1) of the way up to its fill line: the foam lowers as it pours.
function cezvePot(name: string, level: number): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  cezveBody(o, "prop.vessel", "prop.handle", mat(TERRACE_TONES.brassDeep, { rough: 0.4, metal: 0.6 }));
  cezveBrew(o, level);
  return o;
}

addProps({
  cezve: () => cezvePot("cezve", 1),
  ...Object.fromEntries(Array.from({ length: TERRACE_STEPS - 1 }, (_, i) => [terraceLevel("cezve", (i + 1) / TERRACE_STEPS), () => cezvePot(terraceLevel("cezve", (i + 1) / TERRACE_STEPS), (i + 1) / TERRACE_STEPS)])),
});

