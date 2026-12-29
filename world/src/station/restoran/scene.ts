import * as THREE from "three";
import type { Box } from "../../house";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { RESTORAN_SERVED } from "../../anim/kits/kafe/plan";
import { cube, glassLeaf, merged, type Paint, type Parts, type Surface, word } from "../kafe/scene";
import { buildService, type Service, type ServiceEntry } from "../kafe/service";
import { KafeSound } from "../kafe/sound";
import { RESTORAN_TONES as T } from "./theme";

// The restaurant's building and garden, drawn from scripts/venues/restoran.mjs: plaster walls with an oxblood dado and
// framed mirrors on the hull and the west road, a low parapet where the hall backs onto the café and the bar, a glazed
// front with the door at the head of the gate street under a charcoal canopy and the lit RESTORAN fascia, the glass
// wall onto the garden, the open kitchen behind its pass with heat lamps, parquet, tile and deck floors, and the
// garden's pergola hung with festoon lights. Static parts are merged per house material class (a handful of draws);
// the service robots are the café's own service, in the restaurant's livery and on its longer rails.

export type RestoranWall = { box: Box; height: "full" | "cut"; side: string };
export type RestoranFeature = { kind: string; name: string; box: Box };
export type RestoranData = { walls: RestoranWall[]; features: RestoranFeature[]; service: ServiceEntry[]; zone: Box };

export const RESTORAN_SHELL = {
  full: 3.0,
  dado: 1.0,
  parapet: 1.05,
  partition: 1.05,
  sill: 0.35,
  head: 2.55,
  fascia: 2.95,
  mullion: 1.1,
  floor: 0.012,
  parquet: 0.5,
  tile: 0.4,
  board: 0.14,
  border: 0.3,
  letter: { h: 0.28 },
  pergola: { top: 2.9, beam: 0.12, slat: 0.05, pitch: 0.6, sag: 0.18, bulb: 0.045, bulbs: 1.2 },
  inset: 0.001,
  trim: 0.002,
};

const S = RESTORAN_SHELL;
const paint = (surface: Surface, color: string): Paint => ({ surface, color });
const tone = {
  plaster: () => paint("matte", T.plaster),
  oxblood: () => paint("matte", T.oxblood),
  oxbloodDeep: () => paint("matte", T.oxbloodDeep),
  charcoal: () => paint("matte", T.charcoal),
  walnut: () => paint("matte", T.walnut),
  walnutDeep: () => paint("matte", T.walnutDeep),
  stone: () => paint("matte", T.stone),
  stoneDeep: () => paint("matte", T.stoneDeep),
  brass: () => paint("metal", T.brass),
  iron: () => paint("matte", T.iron),
  glass: () => paint("glass", T.glass),
  mirror: () => paint("metal", T.mirror),
  parquet: () => paint("matte", T.parquet),
  parquetDeep: () => paint("matte", T.parquetDeep),
  tile: () => paint("matte", T.tile),
  tileDeep: () => paint("matte", T.tileDeep),
  deck: () => paint("matte", T.deck),
  deckDeep: () => paint("matte", T.deckDeep),
  lamp: () => paint("lit", T.lamp),
  sign: () => paint("lit", T.sign),
  heat: () => paint("lit", T.fire),
  linen: () => paint("matte", T.linen),
};

// The restaurant's door leaves: tall glass in charcoal frames with brass pulls.
export const RESTORAN_LEAF = glassLeaf(tone.charcoal(), tone.brass(), tone.glass(), "restoran.door");

function along(w: RestoranWall): { a: number; b: number; c0: number; c1: number; x: boolean } {
  const [x0, z0, x1, z1] = w.box;
  return x1 - x0 >= z1 - z0 ? { a: x0, b: x1, c0: z0, c1: z1, x: true } : { a: z0, b: z1, c0: x0, c1: x1, x: false };
}

function slab(parts: Parts, m: Paint, w: RestoranWall, a: number, b: number, y0: number, y1: number, grow = 0, shift = 0): void {
  const L = along(w);
  if (L.x) cube(parts, m, a, y0, L.c0 - grow + shift, b, y1, L.c1 + grow + shift);
  else cube(parts, m, L.c0 - grow + shift, y0, a, L.c1 + grow + shift, y1, b);
}

function floors(parts: Parts, f: RestoranFeature): void {
  const [x0, z0, x1, z1] = [f.box[0] + S.inset, f.box[1] + S.inset, f.box[2] - S.inset, f.box[3] - S.inset];
  const y = S.floor;
  if (f.name === "restoran mutfak") {
    let i = 0;
    for (let x = x0; x < x1 - 1e-6; x += S.tile, i++) {
      let j = 0;
      for (let z = z0; z < z1 - 1e-6; z += S.tile, j++) cube(parts, (i + j) % 2 ? tone.tileDeep() : tone.tile(), x, 0, z, Math.min(x1, x + S.tile), y, Math.min(z1, z + S.tile));
    }
    return;
  }
  if (f.name === "restoran salon") {
    // Parquet in squares of five boards, each square turned a quarter from its neighbours, within a dark border.
    const p = S.parquet;
    const n = 5;
    let i = 0;
    for (let x = x0; x < x1 - 1e-6; x += p, i++) {
      let j = 0;
      for (let z = z0; z < z1 - 1e-6; z += p, j++) {
        const xe = Math.min(x1, x + p);
        const ze = Math.min(z1, z + p);
        for (let k = 0; k < n; k++) {
          const m = k % 2 ? tone.parquetDeep() : tone.parquet();
          if ((i + j) % 2) {
            const a = x + (p / n) * k;
            if (a < xe - 1e-6) cube(parts, m, a, 0, z, Math.min(xe, a + p / n - 0.003), y, ze);
          } else {
            const a = z + (p / n) * k;
            if (a < ze - 1e-6) cube(parts, m, x, 0, a, xe, y, Math.min(ze, a + p / n - 0.003));
          }
        }
      }
    }
    return;
  }
  if (f.name === "restoran esik") {
    cube(parts, tone.stone(), x0, 0, z0, x1, y + 0.003, z1);
    return;
  }
  // The garden: deck boards running north-south, framed by a stone border.
  const b = S.border;
  cube(parts, tone.stoneDeep(), x0, 0, z0, x1, y, z0 + b);
  cube(parts, tone.stoneDeep(), x0, 0, z1 - b, x1, y, z1);
  cube(parts, tone.stoneDeep(), x0, 0, z0 + b, x0 + b, y, z1 - b);
  cube(parts, tone.stoneDeep(), x1 - b, 0, z0 + b, x1, y, z1 - b);
  let k = 0;
  for (let x = x0 + b; x < x1 - b - 1e-6; x += S.board, k++) cube(parts, k % 3 === 1 ? tone.deckDeep() : tone.deck(), x, 0, z0 + b, Math.min(x1 - b, x + S.board - 0.006), y + 0.002, z1 - b);
}

function walls(parts: Parts, list: RestoranWall[], features: RestoranFeature[]): void {
  const passes = features.filter((f) => f.kind === "pass");
  for (const w of list) {
    const L = along(w);
    const t = S.trim;
    if (w.height === "full") {
      // Plaster on an oxblood dado under a brass rail, a walnut skirting and a stone cap.
      slab(parts, tone.plaster(), w, L.a, L.b, 0, S.full);
      if (w.side !== "kitchen") {
        slab(parts, tone.oxblood(), w, L.a + t, L.b - t, 0.12, S.dado, 0.008);
        slab(parts, tone.brass(), w, L.a + t * 2, L.b - t * 2, S.dado - 0.005, S.dado + 0.025, 0.014);
      } else slab(parts, tone.tile(), w, L.a + t, L.b - t, 0.12, 1.8, 0.006);
      slab(parts, tone.walnutDeep(), w, L.a + t, L.b - t, 0, 0.12, 0.012);
      slab(parts, tone.stone(), w, L.a + t, L.b - t, S.full, S.full + 0.04, 0.01);
      continue;
    }
    if (w.side === "back") {
      // A low parapet: plaster, oxblood band, walnut skirting and a stone cap the camera looks over.
      slab(parts, tone.plaster(), w, L.a, L.b, 0, S.parapet);
      slab(parts, tone.oxblood(), w, L.a + t, L.b - t, 0.12, S.parapet - 0.25, 0.008);
      slab(parts, tone.walnutDeep(), w, L.a + t, L.b - t, 0, 0.12, 0.012);
      slab(parts, tone.stone(), w, L.a + t, L.b - t, S.parapet, S.parapet + 0.05, 0.03);
      continue;
    }
    if (w.side === "partition") {
      slab(parts, tone.plaster(), w, L.a, L.b, 0, S.partition);
      slab(parts, tone.oxblood(), w, L.a + t, L.b - t, 0.12, S.partition - 0.1, 0.008);
      slab(parts, tone.walnutDeep(), w, L.a + t, L.b - t, 0, 0.12, 0.012);
      slab(parts, tone.stone(), w, L.a + t, L.b - t, S.partition, S.partition + 0.04, 0.03);
      for (const p of passes) {
        if (!L.x || p.box[2] < L.a || p.box[0] > L.b || Math.abs(p.box[1] - L.c0) > 0.01) continue;
        // The pass: a stone ledge on the partition, brass posts carrying a heat-lamp gantry over it.
        cube(parts, tone.stone(), p.box[0], S.partition, L.c0 - 0.12, p.box[2], S.partition + 0.06, L.c1 + 0.12);
        for (const x of [p.box[0] + 0.05, p.box[2] - 0.05]) cube(parts, tone.brass(), x - 0.02, S.partition + 0.06, L.c0 - 0.02, x + 0.02, S.partition + 0.7, L.c1 + 0.02);
        cube(parts, tone.brass(), p.box[0], S.partition + 0.7, L.c0 - 0.04, p.box[2], S.partition + 0.75, L.c1 + 0.04);
        cube(parts, tone.heat(), p.box[0] + 0.1, S.partition + 0.66, L.c0 - 0.025, p.box[2] - 0.1, S.partition + 0.7 + 0.001, L.c1 + 0.025);
      }
      continue;
    }
    // Glass: the front at the street head (a stone sill under tall panes) and the garden wall (floor-to-head panes).
    const sill = w.side === "front" ? S.sill : 0.12;
    slab(parts, w.side === "front" ? tone.stone() : tone.charcoal(), w, L.a, L.b, 0, sill);
    const n = Math.max(1, Math.round((L.b - L.a) / S.mullion));
    for (let k = 0; k < n; k++) {
      const s0 = L.a + ((L.b - L.a) / n) * k;
      const s1 = L.a + ((L.b - L.a) / n) * (k + 1);
      slab(parts, tone.glass(), w, s0 + 0.02, s1 - 0.02, sill, S.head + 0.02, -0.05);
      slab(parts, tone.charcoal(), w, s0 - 0.02, s0 + 0.02, sill, S.head, -0.03);
    }
    slab(parts, tone.charcoal(), w, L.b - 0.02, L.b + 0.02, sill, S.head, -0.03);
    slab(parts, tone.charcoal(), w, L.a, L.b, S.head, S.head + 0.05, 0.0);
    slab(parts, tone.charcoal(), w, L.a, L.b, S.head + 0.05, S.fascia, 0.02);
    slab(parts, tone.brass(), w, L.a, L.b, S.fascia, S.fascia + 0.03, 0.04);
  }
}

// Framed mirrors and pictures over the dado of the west wall, clear of the sideboards' tops.
function interior(parts: Parts, list: RestoranWall[]): void {
  for (const w of list.filter((x) => x.height === "full" && x.side === "west")) {
    const [, z0, x1, z1] = w.box;
    for (let z = z0 + 5.2, k = 0; z < z1 - 1.0; z += 2.1, k++) {
      cube(parts, tone.brass(), x1, 1.3, z - 0.55, x1 + 0.03, 2.5, z + 0.55);
      if (k % 2 === 0) cube(parts, tone.mirror(), x1 + 0.03, 1.36, z - 0.49, x1 + 0.035, 2.44, z + 0.49);
      else cube(parts, k % 4 === 1 ? tone.oxbloodDeep() : tone.walnut(), x1 + 0.03, 1.36, z - 0.49, x1 + 0.035, 2.44, z + 0.49);
      cube(parts, tone.lamp(), x1 + 0.01, 2.56, z - 0.12, x1 + 0.08, 2.6, z + 0.12);
    }
  }
}

function doors(parts: Parts, f: RestoranFeature): void {
  const [x0, z0, x1, z1] = f.box;
  // The garden door: a charcoal frame and transom in the glass wall (its threshold is a floor feature).
  if (z1 - z0 > x1 - x0) {
    for (const [a, b] of [
      [z0, z0 + 0.06],
      [z1 - 0.06, z1],
    ])
      cube(parts, tone.charcoal(), x0 - 0.02, 0, a, x1 + 0.02, S.head, b);
    cube(parts, tone.charcoal(), x0 - 0.02, S.head - 0.05, z0 + 0.06, x1 + 0.02, S.head, z1 - 0.06);
    return;
  }
  // The doorway's charcoal frame under a transom and a stone threshold; its two glass leaves slide (RESTORAN_LEAF).
  for (const a of [x0, x1]) cube(parts, tone.charcoal(), a - 0.03, 0, z0 - 0.02, a + 0.03, S.head, z1 + 0.02);
  cube(parts, tone.charcoal(), x0, S.head - 0.05, z0 - 0.02, x1, S.head, z1 + 0.02);
  cube(parts, tone.charcoal(), x0, S.head, z0 - 0.02, x1, S.fascia, z1 + 0.04);
  cube(parts, tone.brass(), x0, S.fascia, z0 - 0.04, x1, S.fascia + 0.03, z1 + 0.06);
  cube(parts, tone.stone(), x0, 0, z0 - 0.25, x1, S.floor + 0.004, z1 + 0.25);
}

const CANOPY = 0.55;

// The canopy over the street-head front: a flat charcoal slab cantilevered from the fascia, warm strip under its edge.
function canopy(parts: Parts, f: RestoranFeature): void {
  const [x0, , x1, z1] = f.box;
  const deep = CANOPY;
  cube(parts, tone.charcoal(), x0, S.head + 0.06, z1, x1, S.head + 0.16, z1 + deep);
  cube(parts, tone.brass(), x0, S.head + 0.16, z1 + deep - 0.03, x1, S.head + 0.19, z1 + deep + 0.004);
  cube(parts, tone.lamp(), x0 + 0.1, S.head + 0.04, z1 + deep - 0.12, x1 - 0.1, S.head + 0.061, z1 + deep - 0.06);
}

function signs(parts: Parts, features: RestoranFeature[]): void {
  for (const f of features.filter((x) => x.kind === "fascia")) {
    const cx = (f.box[0] + f.box[2]) / 2;
    word(parts, "RESTORAN", cx, S.head + 0.155, f.box[3] + CANOPY - 0.08, S.letter.h, tone.sign());
  }
}

// The pergola over the garden: charcoal beams on the posts (decor), slats across, and festoons of lamp bulbs
// strung between the beams, sagging in straight steps.
function pergola(parts: Parts, f: RestoranFeature): void {
  const [x0, z0, x1, z1] = f.box;
  const P = S.pergola;
  const post = 0.18;
  const y = P.top;
  // Perimeter beams sit on the posts' tops.
  cube(parts, tone.charcoal(), x0, y, z0, x1, y + P.beam, z0 + post);
  cube(parts, tone.charcoal(), x0, y, z1 - post, x1, y + P.beam, z1);
  cube(parts, tone.charcoal(), x0, y - 0.004, z0 + post, x0 + post, y + P.beam - 0.004, z1 - post);
  cube(parts, tone.charcoal(), x1 - post, y - 0.004, z0 + post, x1, y + P.beam - 0.004, z1 - post);
  for (let x = x0 + post + P.pitch; x < x1 - post - 0.1; x += P.pitch) cube(parts, tone.walnut(), x - P.slat / 2, y + P.beam - 0.01, z0 - 0.06, x + P.slat / 2, y + P.beam + 0.05, z1 + 0.06);
  // Festoons: east-west strings every three slats, each a run of short straight wires stepping down to the middle.
  for (let z = z0 + 1.2; z < z1 - 0.6; z += 2.35) {
    const n = 12;
    const span = x1 - x0 - post * 2;
    for (let i = 0; i < n; i++) {
      const a = x0 + post + (span / n) * i;
      const b = a + span / n;
      const k = (i + 0.5) / n;
      const drop = P.sag * 4 * k * (1 - k);
      cube(parts, tone.iron(), a, y - 0.02 - drop, z - 0.004, b, y - 0.012 - drop, z + 0.004);
      const q = P.bulb;
      cube(parts, tone.lamp(), (a + b) / 2 - q / 2, y - 0.07 - drop, z - q / 2, (a + b) / 2 + q / 2, y - 0.07 - drop + q * 1.3, z + q / 2);
    }
  }
}

export type RestoranScene = {
  group: THREE.Group;
  service: Service;
  update(time: number, dt: number, actors: { x: number; y: number }[], clock?: number): void;
  moving(): boolean;
  listen(audio: AudioEngine, bank: SoundBank): void;
};

// The restaurant's robots: the hall's in charcoal and white like waiters, the kitchen's in chef's white and charcoal.
export const RESTORAN_LIVERY: Record<string, string> = { plate: T.charcoal, shade: T.ivory, joint: T.brass, visor: "#121315", eyes: T.lamp, core: T.oxblood };
export const RESTORAN_KITCHEN_LIVERY: Record<string, string> = { ...RESTORAN_LIVERY, plate: T.ivory, shade: T.charcoal, joint: T.steel };

export function buildRestoran(data: RestoranData, options: { reducedMotion?: boolean } = {}): RestoranScene {
  const group = new THREE.Group();
  group.name = "restoran";
  const parts: Parts = new Map();
  for (const f of data.features.filter((x) => x.kind === "floor")) floors(parts, f);
  walls(parts, data.walls, data.features);
  interior(parts, data.walls);
  for (const f of data.features.filter((x) => x.kind === "door")) doors(parts, f);
  for (const f of data.features.filter((x) => x.kind === "canopy")) canopy(parts, f);
  signs(parts, data.features);
  for (const f of data.features.filter((x) => x.kind === "pergola")) pergola(parts, f);
  for (const m of merged(parts, "restoran.shell")) group.add(m);
  const service = buildService(data.service, { ...options, zone: data.zone, name: "restoran", reach: RESTORAN_SERVED.reach, livery: RESTORAN_LIVERY, kitchenLivery: RESTORAN_KITCHEN_LIVERY });
  group.add(service.group);
  let sound: KafeSound | null = null;
  return {
    group,
    service,
    update(time, _dt, actors, clock) {
      service.update(time, actors, clock);
      const heard = service.heard();
      sound?.update(heard, time);
    },
    moving: () => service.moving(),
    listen(audio, bank) {
      sound ??= new KafeSound(audio, bank);
    },
  };
}

