import * as THREE from "three";
import { bookKind, lookOf } from "../../items/books";
import { G, mat } from "../../items/kit";
import { buildProp } from "../../fx/props";
import { cloneMaterials, fade } from "../../fx/glow";
import "../../fx/props/books";
import "../../fx/props/plaj";
import { copiesOf } from "../../anim/spots";
import type { FxState, Spot } from "../../anim/kits/types";
import { bookSlot, READ_TRIP, SHELF_BOOK } from "../../anim/kits/plaj/lounge";
import { FOLDED, shelfTowel, TOWEL_PANEL, TOWEL_TRIP, panelsAt } from "../../anim/kits/plaj/towel";
import { CASTLE, CASTLE_TRIP, PIECES, builtAt, pit, rackPail, rackSpade, shownAt, spadeIn } from "../../anim/kits/plaj/castle";
import { inHand, paceScale, route, sourceOf, type TripTimes } from "../../anim/kits/plaj/trip";
import { PLAJ_CASTLE, PLAJ_CLOCK, PLAJ_STATES, plajNow } from "../../anim/kits/plaj/states";
import { PLAJ_CONTACT as C } from "./contact";
import { PLAJ_PROP_TONES } from "../../fx/props/plaj";
import type { Venue } from "../layout";
import type { PlajPart } from "./part";

// The beach's movable stock: the book on the buffet shelf's take board, the folded towels of the towel shelf's take
// stack, the take set's pail and spade on the toy rack, and the sandcastle on its place. The shelf's, the shelf's and
// the rack's models leave these places empty; this layer draws the copies there and stops drawing one at the exact
// frame a play's hand takes it (the move draws the held copy from that frame on, at the same transform), and draws
// it again from the frame the hand lets it go. Both sides read one timeline (anim/kits/plaj/trip.ts inHand), so the
// hand-over is one crossfade by construction. The castle is drawn as the build's own time builds it, and after the
// build from the server's castle (PLAJ_CASTLE: how long it was built for); once its time is up it goes the next time
// its place is out of view, never on camera. Everything here is a pure function of the plays' states and the clock.

type Copy = { o: THREE.Object3D; place(o: THREE.Object3D): void };

function placed(kind: string, at: number[], yaw: number, turn = 0): Copy {
  const o = buildProp(kind);
  cloneMaterials(o);
  const place = (q: THREE.Object3D) => {
    q.position.set(at[0], at[1], at[2]);
    q.quaternion.setFromEuler(new THREE.Euler(turn, yaw, 0, "YXZ"));
  };
  place(o);
  return { o, place };
}

// How much of the take copy a destination's play leaves in its place: 1 there, 0 in hand.
function left(trip: TripTimes, move: string, st: FxState | undefined, s: Spot): number {
  if (!st || st.move !== move) return 1;
  return 1 - inHand(trip, sourceOf(trip, s), s, st.phase, st.t, st.stopped, st.walk);
}

// The castle's pieces in its place's frame (x across, z towards the kneeling builder): the four towers and the two
// storeys of the keep (turned out of the pail: the pail's inside, a hair smaller), the walls between the towers, and
// the square merlons on the towers' tops.
const K = C.castle;
const BLOCK = C.pail.top - 2 * C.pail.wall - 0.004;

function towerBoxes(i: number): { at: [number, number, number]; size: [number, number, number] }[] {
  const p = PIECES[i];
  const h = C.pail.h - C.pail.wall - 0.004;
  const y0 = K.patch + p.base;
  const out = [{ at: [p.x, y0 + h / 2, p.z] as [number, number, number], size: [BLOCK, h, BLOCK] as [number, number, number] }];
  // Merlons on a corner tower's top and the keep's top: four small square blocks at the corners.
  if (i < 4 || i === 5) {
    const m = 0.045;
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      out.push({ at: [p.x + dx * (BLOCK / 2 - m / 2), y0 + h + m / 2, p.z + dz * (BLOCK / 2 - m / 2)], size: [m, m, m] });
  }
  return out;
}

function wallBoxes(n: number, rise: number): { at: [number, number, number]; size: [number, number, number] }[] {
  const a = K.tower.at;
  const len = 2 * a - BLOCK;
  const h = K.wall.h * rise;
  const walls: { at: [number, number, number]; size: [number, number, number] }[] = [
    { at: [0, K.patch + h / 2, a], size: [len, h, K.wall.t] },
    { at: [a, K.patch + h / 2, 0], size: [K.wall.t, h, len] },
    { at: [0, K.patch + h / 2, -a], size: [len, h, K.wall.t] },
    { at: [-a, K.patch + h / 2, 0], size: [K.wall.t, h, len] },
  ];
  return walls.slice(0, n);
}

export function buildPlajStock(v: Venue): PlajPart {
  void v;
  const group = new THREE.Group();
  group.name = "plaj.stock";
  // ---- the shelf's book
  const shelves = copiesOf("plaj_book_shelf");
  const loungers = copiesOf("plaj_lounger");
  const books = new Map<string, { copy: Copy; kind: string }>();
  const bookOf = (shelf: Spot, genre: string | null) => {
    const kind = bookKind("book", genre);
    const hit = books.get(shelf.id);
    if (hit && hit.kind === kind) return hit.copy;
    if (hit) group.remove(hit.copy.o);
    const look = lookOf(genre);
    const at = bookSlot(shelf, { h: look.size.h, w: look.size.w });
    const copy = placed(kind, at.at, at.yaw);
    copy.o.name = `stock.${shelf.id}.book`;
    group.add(copy.o);
    books.set(shelf.id, { copy, kind });
    return copy;
  };
  for (const sh of shelves) bookOf(sh, null);
  // ---- the towel shelf's take stack: its towels from the bottom; the top one is the one taken
  const towels: { shelf: Spot; layer: Copy[] }[] = [];
  for (const sh of copiesOf("plaj_towel_shelf")) {
    const top = shelfTowel(sh);
    const layer: Copy[] = [];
    for (let n = 0; n < C.towelShelf.per; n++) {
      const below = (C.towelShelf.per - 1 - n) * C.towelShelf.folded.t;
      for (const p of panelsAt(FOLDED)) {
        const c = Math.cos(top.yaw);
        const sn = Math.sin(top.yaw);
        const at = [top.origin[0] + p.at[0] * c + p.at[2] * sn, top.origin[1] - below + p.at[1], top.origin[2] - p.at[0] * sn + p.at[2] * c];
        const copy = placed(TOWEL_PANEL, at, top.yaw, p.turn);
        copy.o.name = `stock.${sh.id}.towel.${n}`;
        group.add(copy.o);
        layer.push(copy);
      }
    }
    towels.push({ shelf: sh, layer });
  }
  // ---- the toy rack's take set
  const racks: { rack: Spot; pail: Copy; spade: THREE.Object3D }[] = [];
  for (const r of copiesOf("plaj_toy_rack")) {
    const pail = placed("plaj.pail", rackPail(r), r.place.yaw);
    pail.o.children.forEach((c, i) => (c.visible = i === 0));
    pail.o.name = `stock.${r.id}.pail`;
    const sp = rackSpade(r);
    const h = spadeIn(sp.hand, sp.tip, false, 0, r.place.yaw);
    const spade = buildProp("plaj.spade");
    cloneMaterials(spade);
    spade.children.forEach((c, i) => (c.visible = i === 0));
    spade.position.set(h.at![0], h.at![1], h.at![2]);
    spade.quaternion.setFromEuler(new THREE.Euler(h.rot![0], h.rot![1], h.rot![2], "YXZ"));
    spade.name = `stock.${r.id}.spade`;
    group.add(pail.o, spade);
    racks.push({ rack: r, pail, spade });
  }
  // ---- the sandcastle: one instanced mesh of sand blocks, and the pit
  const places = copiesOf("plaj_sandcastle");
  const towelPlaces = copiesOf("plaj_towel");
  const sand = new THREE.InstancedMesh(G.box(1, 1, 1), mat(PLAJ_PROP_TONES.sandWet, { rough: 1 }), 64);
  sand.name = "plaj.castle";
  sand.count = 0;
  sand.castShadow = true;
  sand.receiveShadow = true;
  group.add(sand);
  const pitMesh = new THREE.Mesh(G.box(1, 1, 1), mat("#b99b66", { rough: 1 }));
  pitMesh.name = "plaj.castle.pit";
  pitMesh.visible = false;
  group.add(pitMesh);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  // The last build this layer saw end: what it built, until the server's castle arrives with the same.
  let last: { loop: number; at: number } | null = null;
  // Whether the castle's place was in the camera's view, and on which update that was measured: an expired castle is
  // only dropped on an update that follows a measurement of it out of view (moving() runs between two updates, and may
  // be skipped when something else of the station already moves).
  let seenCastle = true;
  let seenOn = -1;
  let tick = 0;
  let gone = false;
  const castleSphere = (s: Spot) => new THREE.Sphere(new THREE.Vector3(...s.model(0, 0.2, 0)), 0.8);

  const drawCastle = (s: Spot, towersN: number, wallsN: number, wallRise: number, flatten: number, pitScoops: number) => {
    let n = 0;
    const add = (b: { at: [number, number, number]; size: [number, number, number] }) => {
      const w = s.model(b.at[0], 0, b.at[2]);
      const h = b.size[1] * (1 - flatten);
      if (h < 0.002) return;
      pos.set(w[0], K.patch + (b.at[1] - K.patch) * (1 - flatten), w[2]);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
      m4.compose(pos, quat, scale.set(b.size[0], h, b.size[2]));
      sand.setMatrixAt(n++, m4);
    };
    for (let i = 0; i < towersN; i++) for (const b of towerBoxes(i)) add(b);
    for (const b of wallBoxes(wallsN, wallRise)) add(b);
    sand.count = n;
    sand.instanceMatrix.needsUpdate = true;
    sand.computeBoundingSphere();
    // The pit the sand came from: a damp square that grows with every spadeful, a hair over the patch.
    if (pitScoops > 0) {
      const k = Math.min(1, pitScoops / 12);
      const p = pit(s, 0);
      pitMesh.position.set(p[0], K.patch + 0.0015, p[2]);
      pitMesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
      pitMesh.scale.set(K.pit.w * (0.4 + 0.6 * k), 0.002, K.pit.d * (0.4 + 0.6 * k));
      pitMesh.visible = true;
    } else pitMesh.visible = false;
  };

  return {
    group,
    update(time) {
      tick++;
      const now = PLAJ_CLOCK.frame === PLAJ_CLOCK.now ? PLAJ_CLOCK.time : time;
      void now;
      // The book: hidden while a lounger's reading play has it in hand, in the look of the book that play reads.
      for (const sh of shelves) {
        let k = 1;
        for (const l of loungers) {
          const st = PLAJ_STATES.get(l.id);
          if (st?.move === "read.plaj_lounger" && sourceOf(READ_TRIP, l).id === sh.id) k = Math.min(k, left(READ_TRIP, "read.plaj_lounger", st, l));
        }
        const copy = bookOf(sh, SHELF_BOOK.genre);
        copy.o.visible = k > 0.001;
        fade(copy.o, k);
      }
      // The towel: the top towel of the take stack leaves with the hand.
      for (const t of towels) {
        let k = 1;
        for (const p of towelPlaces) k = Math.min(k, left(TOWEL_TRIP, "plaj_towel", PLAJ_STATES.get(p.id), p));
        const top = t.layer.slice(t.layer.length - panelsAt(FOLDED).length);
        for (const c of top) {
          c.o.visible = k > 0.001;
          fade(c.o, k);
        }
      }
      // The pail and spade.
      for (const r of racks) {
        let k = 1;
        for (const p of places) k = Math.min(k, left(CASTLE_TRIP, "plaj_sandcastle", PLAJ_STATES.get(p.id), p));
        r.pail.o.visible = r.spade.visible = k > 0.001;
        fade(r.pail.o, k);
        fade(r.spade, k);
      }
      // The castle.
      const s = places[0];
      if (!s) return;
      const st = PLAJ_STATES.get(s.id);
      const view = PLAJ_CASTLE.view;
      const building = st?.move === "plaj_sandcastle" && st.phase !== "idle";
      if (building && st) {
        gone = false;
        const enter = st.phase === "enter";
        const loopNow = st.phase === "loop" ? st.cycle * CASTLE.loop + st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.cycle * CASTLE.loop + st.stopped.t + st.t : -1;
        if (enter) {
          // Before its first piece an old castle is levelled as the place is smoothed (the move's arrival).
          const old = view && view.until > plajNow() ? builtAt(view.loop_ms / 1000) : last ? builtAt(last.loop) : null;
          // The smoothing is the arrival's spare time, after the walk from the rack: the castle goes down over it.
          const src = sourceOf(CASTLE_TRIP, s);
          const arrive = CASTLE_TRIP.core + CASTLE_TRIP.pivot + route(src.stand, s.stand).seconds / paceScale(st.walk);
          const flatten = Math.min(1, Math.max(0, (st.t - arrive - 1.2) / 6));
          if (old) drawCastle(s, old.pieces >= PIECES.length ? PIECES.length - 1 : old.pieces, old.walls, 1, flatten, 0);
          else drawCastle(s, 0, 0, 1, 0, 0);
          return;
        }
        const stopLoop = st.phase === "exit" && st.stopped?.phase === "loop" ? st.cycle * CASTLE.loop + st.stopped.t : loopNow;
        const shown = shownAt(loopNow, st.phase === "exit" ? stopLoop : loopNow + CASTLE.loop);
        const scoops = Math.floor(loopNow / CASTLE.loop) * 3 + Math.min(3, Math.floor((loopNow % CASTLE.loop) / 1.9));
        drawCastle(s, shown.towers, shown.walls, 1, 0, scoops);
        last = { loop: Math.max(0, stopLoop), at: time };
        return;
      }
      // After the build: the server's castle (or the last build seen, until the server's arrives).
      const loop = view ? view.loop_ms / 1000 : last ? last.loop : null;
      const expired = view ? view.until <= plajNow() : !last;
      if (loop === null || gone) {
        drawCastle(s, 0, 0, 1, 0, 0);
        return;
      }
      if (expired && !seenCastle && seenOn === tick - 1) {
        gone = true;
        last = null;
        drawCastle(s, 0, 0, 1, 0, 0);
        return;
      }
      const b = builtAt(loop);
      drawCastle(s, b.pieces >= PIECES.length ? PIECES.length - 1 : b.pieces, b.walls, 1, 0, b.pieces * 3);
    },
    moving(seen) {
      const s = places[0];
      seenCastle = s ? seen(castleSphere(s)) : false;
      seenOn = tick;
      return false;
    },
    listen() {},
    roots: () => [],
  };
}

